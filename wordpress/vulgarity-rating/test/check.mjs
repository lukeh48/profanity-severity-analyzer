// Run with `node test/check.mjs` (needs the vulgarity-analyzer folder next to this one).
import assert from "node:assert/strict";
import { summarize, rate, describeCounts, formatDuration, durationFor } from "../js/summary.js";
import { donutArcs, DONUT } from "../js/donut.js";
import { makeEntry, addEntry, removeEntry, filterEntries, countByRating, ratingOf, parseList, loadList, saveList, STORAGE_KEY } from "../js/recent.js";
import { looksLikeWebLink, parseJobInput, DEMO_KEY } from "../js/analyzer.js";

const seg = (severity, t = 1) => ({ severity, start_time: t, end_time: t + 0.5, text: "x" });
let n = 0; const ok = (f) => { f(); n++; };

// ---- summary ----
ok(() => { const s = summarize([], 300); assert.equal(s.verdict, "Kids"); assert.equal(s.total, 0); assert.ok(s.audiences.every((a) => a.ok)); });
ok(() => { const s = summarize([seg("mild")], 600); assert.equal(s.verdict, "Kids"); assert.deepEqual(s.counts, { mild: 1, strong: 0, severe: 0 }); });
ok(() => { const s = summarize([seg("strong")], 600); assert.equal(s.verdict, "Teens"); assert.deepEqual(s.audiences.map((a) => a.ok), [false, true, true, true]); });   // no strong words for kids
ok(() => { const s = summarize([seg("severe")], 600); assert.equal(s.verdict, "Adults"); assert.deepEqual(s.audiences.map((a) => a.ok), [false, false, false, true]); });
ok(() => { assert.equal(rate({ mild: 3, strong: 0, severe: 0 }, 3, 60).verdict, "Teens"); });             // 3 points in 1 min: over Kids (2), within Teens (4)
ok(() => { assert.equal(rate({ mild: 3, strong: 0, severe: 0 }, 3, 3600).verdict, "Kids"); });            // same 3 points in an hour: 0.1 x 60 = 6 allowed
ok(() => { assert.equal(rate({ mild: 0, strong: 0, severe: 0 }, 0, 0).verdict, "Kids"); });               // unknown length never crashes
ok(() => { assert.equal(describeCounts({ mild: 0, strong: 0, severe: 0 }), "No flagged moments"); assert.equal(describeCounts({ mild: 8, strong: 3, severe: 1 }), "12 flagged moments: 8 mild, 3 strong, 1 severe"); assert.equal(describeCounts({ mild: 1, strong: 0, severe: 0 }), "1 flagged moment: 1 mild"); });
ok(() => { assert.equal(formatDuration(754), "12:34"); assert.equal(formatDuration(3725), "1:02:05"); assert.equal(formatDuration(5), "0:05"); assert.equal(formatDuration(NaN), ""); });
ok(() => { assert.equal(durationFor({ result: { duration: 90.5 } }, []), 90.5); assert.equal(durationFor({ result: {} }, [seg("mild", 10)]), 11); assert.equal(durationFor({}, []), 1); });

// ---- donut ----
ok(() => assert.deepEqual(donutArcs({ mild: 0, strong: 0, severe: 0 }), []));
ok(() => { const a = donutArcs({ mild: 4, strong: 0, severe: 0 }); const c = 2 * Math.PI * DONUT.radius; assert.equal(a.length, 1); assert.ok(Math.abs(a[0].length - c) < 1e-9); assert.equal(a[0].offset, 0); });   // one severity = a full ring, no gap
ok(() => {
  const arcs = donutArcs({ mild: 2, strong: 1, severe: 1 }); const c = 2 * Math.PI * DONUT.radius;
  assert.deepEqual(arcs.map((a) => a.severity), ["mild", "strong", "severe"]);
  assert.ok(Math.abs(arcs.reduce((s, a) => s + a.fraction, 0) - 1) < 1e-9);
  assert.ok(Math.abs(-arcs[1].offset - 0.5 * c) < 1e-9);                       // strong starts half way round
  assert.ok(arcs.every((a) => a.length > 0 && a.length < c));
});
ok(() => { const arcs = donutArcs({ mild: 1000, strong: 1, severe: 0 }); assert.ok(arcs[1].length >= 0.5); });   // a tiny slice stays visible

// ---- recent list ----
const KEY = (c) => c.repeat(32);
const entry = (c, name, counts, duration, savedAt = 1) => makeEntry(KEY(c), name, { counts, score: counts.mild + 2 * counts.strong + 3 * counts.severe, duration }, savedAt);
const clean = entry("a", "Cooking Show.mp4", { mild: 0, strong: 0, severe: 0 }, 600, 1);
const mid = entry("b", "gym vlog.mp4", { mild: 0, strong: 2, severe: 0 }, 600, 2);
const bad = entry("c", "Roast.mp4", { mild: 0, strong: 0, severe: 2 }, 600, 3);
ok(() => { assert.equal(ratingOf(clean), "Kids"); assert.equal(ratingOf(mid), "Teens"); assert.equal(ratingOf(bad), "Adults"); });
let list = [];
ok(() => { list = addEntry(addEntry(addEntry(list, clean), mid), bad); assert.deepEqual(list.map((e) => e.filename), ["Roast.mp4", "gym vlog.mp4", "Cooking Show.mp4"]); });          // newest first
ok(() => { const again = addEntry(list, { ...clean, savedAt: 9 }); assert.equal(again.length, 3); assert.equal(again[0].key, clean.key); });                                     // same video: one line
ok(() => assert.equal(addEntry(list, entry("d", "new", { mild: 0, strong: 0, severe: 0 }, 60), 3).length, 3));                                                                   // cap
ok(() => assert.deepEqual(removeEntry(list, mid.key).map((e) => e.key), [bad.key, clean.key]));
ok(() => { assert.equal(filterEntries(list).length, 3); assert.deepEqual(filterEntries(list, { audience: "Teens" }).map((e) => e.filename), ["gym vlog.mp4"]); assert.equal(filterEntries(list, { audience: "Workplace" }).length, 0); });
ok(() => { assert.deepEqual(filterEntries(list, { query: "COOK" }).map((e) => e.filename), ["Cooking Show.mp4"]); assert.equal(filterEntries(list, { audience: "Kids", query: "gym" }).length, 0); assert.equal(filterEntries(list, { query: "  " }).length, 3); });
ok(() => assert.deepEqual(countByRating(list, ["Kids", "Teens", "Workplace", "Adults"]), { All: 3, Kids: 1, Teens: 1, Workplace: 0, Adults: 1 }));

// ---- reading storage back: bad data never breaks the page ----
ok(() => { assert.deepEqual(parseList("not json"), []); assert.deepEqual(parseList('{"a":1}'), []); assert.deepEqual(parseList("[null, 5, {}]"), []); });
ok(() => { const text = JSON.stringify([{ ...clean, key: "nope" }, clean, { ...mid, counts: { mild: -1, strong: 0, severe: 0 } }, { ...bad, duration: 0 }]); assert.deepEqual(parseList(text).map((e) => e.key), [clean.key]); });
ok(() => { const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }; assert.ok(saveList(list, storage)); assert.deepEqual(loadList(storage), list); assert.ok(store.has(STORAGE_KEY)); });
ok(() => { const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } }; assert.deepEqual(loadList(blocked), []); assert.equal(saveList(list, blocked), false); });
ok(() => {   // reading globalThis.localStorage itself throws (as in a browser that blocks storage)
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
  assert.deepEqual(loadList(), []); assert.equal(saveList(list), false);
  delete globalThis.localStorage;
});
ok(() => assert.equal(loadList({ getItem: () => null, setItem() {} }).length, 0));

// ---- reused Analyzer helpers behave as this plugin expects ----
ok(() => { assert.equal(parseJobInput("abcdef0123456789abcdef0123456789"), "abcdef0123456789abcdef0123456789"); assert.equal(parseJobInput("demo"), DEMO_KEY); assert.ok(looksLikeWebLink("https://x.com/a.mp4")); });

console.log(`summary/donut/recent: ${n} checks passed`);
