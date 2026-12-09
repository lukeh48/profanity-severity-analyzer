// Tests for js/upload.js using a FAKE server (no network). Run: node test/upload_check.mjs
import assert from "node:assert/strict";
import { checkFile, planChunks, formatBytes, uploadVideo, UploadError, MAX_BYTES } from "../js/upload.js";

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fakeFile = (name, size) => ({ name, size, slice: (a, b) => ({ a, b, len: b - a }) });

await test("checkFile accepts allowed types, rejects others", () => {
  assert.equal(checkFile(fakeFile("a.MP4", 10)).ok, true);
  assert.equal(checkFile(fakeFile("a.exe", 10)).ok, false);
  assert.equal(checkFile(fakeFile("noext", 10)).ok, false);
  assert.equal(checkFile(fakeFile("a.mp4", 0)).ok, false);
  assert.equal(checkFile(fakeFile("a.mp4", MAX_BYTES + 1)).ok, false);
  assert.equal(checkFile(null).ok, false);
});
await test("planChunks covers the file exactly", () => {
  assert.deepEqual(planChunks(10, 4), [{ offset: 0, end: 4 }, { offset: 4, end: 8 }, { offset: 8, end: 10 }]);
  assert.deepEqual(planChunks(4, 4), [{ offset: 0, end: 4 }]);
  assert.deepEqual(planChunks(0, 4), []);
});
await test("formatBytes", () => {
  assert.equal(formatBytes(500), "500 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(3 * 1024 ** 3), "3.0 GB");
});

function makeServer({ failFirstPut = false, conflictOnce = false } = {}) {
  const log = []; let stored = 0, putCalls = 0, conflicted = false;
  const fetchImpl = async (url, init) => {
    log.push(`${init.method} ${url}`);
    if (init.method === "POST") return json(200, { key: "a".repeat(32), _body: JSON.parse(init.body) });
    putCalls++;
    if (failFirstPut && putCalls === 1) throw new TypeError("network down");
    const offset = Number(new URL(url, "http://x").searchParams.get("offset"));
    if (conflictOnce && !conflicted && offset > 0) { conflicted = true; return json(409, { code: "x", message: "offset", data: { status: 409, received: 0 } }); }
    if (offset !== stored) return json(409, { data: { status: 409, received: stored } });
    stored += init.body.len;
    return json(200, { received: stored });
  };
  return { fetchImpl, log, get stored() { return stored; } };
}

await test("uploads in pieces, reports progress, returns key", async () => {
  const s = makeServer(); const seen = [];
  const key = await uploadVideo(fakeFile("v.mp4", 10), { fetchImpl: s.fetchImpl, chunkBytes: 4, onProgress: (p) => seen.push(p.sent), retryDelayMs: 0 });
  assert.equal(key, "a".repeat(32));
  assert.equal(s.stored, 10);
  assert.deepEqual(seen, [0, 4, 8, 10]);
  assert.match(s.log[1], /\/jobs\/a{32}\/video\?offset=0$/);
});
await test("retries after a network error", async () => {
  const s = makeServer({ failFirstPut: true });
  await uploadVideo(fakeFile("v.mp4", 10), { fetchImpl: s.fetchImpl, chunkBytes: 4, retryDelayMs: 0 });
  assert.equal(s.stored, 10);
});
await test("resyncs when the server answers 409 with its offset", async () => {
  const s = makeServer({ conflictOnce: true });
  await uploadVideo(fakeFile("v.mp4", 10), { fetchImpl: s.fetchImpl, chunkBytes: 4, retryDelayMs: 0 });
  assert.equal(s.stored, 10);
});
await test("shows the server's message when creating the job fails", async () => {
  const fetchImpl = async () => json(400, { message: "Unsupported type" });
  await assert.rejects(uploadVideo(fakeFile("v.mp4", 10), { fetchImpl }), (e) => e instanceof UploadError && /Unsupported/.test(e.message));
});
await test("413 gives a size message", async () => {
  const fetchImpl = async () => json(413, {});
  await assert.rejects(uploadVideo(fakeFile("v.mp4", 10), { fetchImpl }), /too large/);
});
await test("rejects a bad file without calling the server", async () => {
  let called = false;
  await assert.rejects(uploadVideo(fakeFile("v.exe", 10), { fetchImpl: async () => { called = true; } }), UploadError);
  assert.equal(called, false);
});
await test("gives up after repeated network failures", async () => {
  let n = 0;
  const fetchImpl = async (u, i) => { if (i.method === "POST") return json(200, { key: "b".repeat(32) }); n++; throw new TypeError("down"); };
  await assert.rejects(uploadVideo(fakeFile("v.mp4", 10), { fetchImpl, retryDelayMs: 0 }), /connection was lost/);
  assert.equal(n, 4);
});
console.log(`\n${passed} upload checks passed`);
