// Tests for js/linkImport.js with a FAKE server. Run: node test/linkImport_check.mjs
import assert from "node:assert/strict";
import { importFromLink, looksLikeWebLink, LinkError } from "../js/linkImport.js";

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

await test("looksLikeWebLink", () => {
  assert.equal(looksLikeWebLink("https://a.com/x.mp4"), true);
  assert.equal(looksLikeWebLink(" http://a.com/x "), true);
  assert.equal(looksLikeWebLink("a".repeat(32)), false);
  assert.equal(looksLikeWebLink("ftp://a.com/x"), false);
  assert.equal(looksLikeWebLink("hello world"), false);
});

function server({ steps = 3, size = 10, busyOnce = false, flaky = false, startStatus = 200 } = {}) {
  let n = 0, busy = busyOnce, failed = !flaky; const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    if (url.endsWith("/import")) return startStatus === 200 ? json(200, { key: "c".repeat(32), size, filename: "clip.mp4" }) : json(startStatus, { message: "nope" });
    if (busy) { busy = false; return json(429, { message: "busy" }); }
    if (!failed) { failed = true; throw new TypeError("down"); }
    n++;
    return json(200, { received: Math.min(n * 4, size), size, done: n >= steps });
  };
  return { fetchImpl, calls };
}

await test("takes steps until done, reports progress, returns key", async () => {
  const s = server(); const seen = [];
  const key = await importFromLink(" https://a.com/clip.mp4 ", { fetchImpl: s.fetchImpl, onProgress: (p) => seen.push(p.sent), retryDelayMs: 0 });
  assert.equal(key, "c".repeat(32));
  assert.deepEqual(seen, [0, 4, 8, 10]);
  assert.equal(s.calls.length, 4);
});
await test("waits out a 'busy' answer", async () => {
  const s = server({ busyOnce: true });
  await importFromLink("https://a.com/clip.mp4", { fetchImpl: s.fetchImpl, retryDelayMs: 0 });
});
await test("retries after a network error", async () => {
  const s = server({ flaky: true });
  await importFromLink("https://a.com/clip.mp4", { fetchImpl: s.fetchImpl, retryDelayMs: 0 });
});
await test("shows the server's message for a rejected link", async () => {
  const s = server({ startStatus: 400 });
  await assert.rejects(importFromLink("https://a.com/x.mp4", { fetchImpl: s.fetchImpl }), (e) => e instanceof LinkError && e.message === "nope");
});
await test("explains a missing endpoint (old plugin)", async () => {
  const s = server({ startStatus: 404 });
  await assert.rejects(importFromLink("https://a.com/x.mp4", { fetchImpl: s.fetchImpl }), /plugin needs updating/);
});
await test("stops with a clear message after repeated network failures", async () => {
  const fetchImpl = async (url) => { if (url.endsWith("/import")) return json(200, { key: "d".repeat(32), size: 5, filename: "a.mp4" }); throw new TypeError("down"); };
  await assert.rejects(importFromLink("https://a.com/x.mp4", { fetchImpl, retryDelayMs: 0 }), /connection was lost/);
});
await test("YouTube: polls the ticket, then continues with the normal steps", async () => {
  const calls = []; let polls = 0; const seen = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url.endsWith("/import")) return json(200, { ticket: "t".repeat(32), phase: "downloading", percent: 0 });
    if (url.includes("/import/status/")) { polls++; return polls < 3 ? json(200, { phase: "downloading", percent: polls * 30 }) : json(200, { phase: "ready", key: "e".repeat(32), size: 8, filename: "youtube-x.mp4" }); }
    return json(200, { received: 8, size: 8, done: true });
  };
  const key = await importFromLink("https://youtu.be/dQw4w9WgXcQ", { fetchImpl, pollMs: 0, onProgress: (p) => seen.push(p.phase ?? "bytes") });
  assert.equal(key, "e".repeat(32));
  assert.equal(polls, 3);
  assert.deepEqual(seen.slice(0, 3), ["fetching", "fetching", "fetching"]);
  assert.match(calls.at(-1), /\/import\/e{32}\/step$/);
});
await test("YouTube: shows the server's reason when the download fails", async () => {
  const fetchImpl = async (url) => url.endsWith("/import") ? json(200, { ticket: "t".repeat(32) }) : json(502, { message: "The video couldn't be downloaded: Video unavailable" });
  await assert.rejects(importFromLink("https://youtu.be/dQw4w9WgXcQ", { fetchImpl, pollMs: 0 }), /Video unavailable/);
});
await test("YouTube not enabled: server's 501 message is shown", async () => {
  const fetchImpl = async () => json(501, { message: "YouTube links aren't enabled on this server yet." });
  await assert.rejects(importFromLink("https://youtu.be/dQw4w9WgXcQ", { fetchImpl }), /aren't enabled/);
});
console.log(`\n${passed} link import checks passed`);
