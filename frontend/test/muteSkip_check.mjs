// Run with `node test/muteSkip_check.mjs`
import assert from "node:assert/strict";
import { buildWindows, windowAt, decideAction, LEAD_SECONDS, TAIL_SECONDS, SKIP_EXTRA_SECONDS } from "../js/muteSkip.js";

const seg = (start, end) => ({ start_time: start, end_time: end, text: "x", severity: "mild" });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} should equal ${b}`);

// A window starts a little early and ends a little late
let w = buildWindows([seg(10, 11)]);
assert.equal(w.length, 1);
near(w[0].start, 10 - LEAD_SECONDS);
near(w[0].end, 11 + TAIL_SECONDS);

// Never starts before 0
assert.equal(buildWindows([seg(0.1, 0.5)])[0].start, 0);

// Sorts unsorted input
w = buildWindows([seg(30, 31), seg(5, 6)]);
assert.deepEqual(w.map((x) => Math.round(x.start)), [5, 30]);

// Overlapping windows merge into one; separate ones stay separate
w = buildWindows([seg(10, 11), seg(11.2, 12), seg(20, 21)]);
assert.equal(w.length, 2);
near(w[0].start, 10 - LEAD_SECONDS);
near(w[0].end, 12 + TAIL_SECONDS);

// Input is not modified
const input = [seg(30, 31), seg(5, 6)];
buildWindows(input);
assert.equal(input[0].start_time, 30);

// No flags -> no windows -> nothing to do
assert.deepEqual(buildWindows([]), []);
assert.deepEqual(decideAction("mute", [], 5), { mute: false, skipTo: null });

// windowAt: start is inside, end is outside
w = buildWindows([seg(10, 11)]);
assert.ok(windowAt(w, 9.71));
assert.equal(windowAt(w, 9.69), null);
assert.ok(windowAt(w, 11.1));
assert.equal(windowAt(w, 11.16), null);

// decideAction
assert.deepEqual(decideAction("mute", w, 10.5), { mute: true, skipTo: null });
assert.deepEqual(decideAction("mute", w, 20), { mute: false, skipTo: null });
const skip = decideAction("skip", w, 10.5);
assert.equal(skip.mute, false);
near(skip.skipTo, 11 + TAIL_SECONDS + SKIP_EXTRA_SECONDS);
// the skip target is OUTSIDE the window, so we can never skip twice in a row
assert.equal(windowAt(w, skip.skipTo), null);
assert.deepEqual(decideAction("none", w, 10.5), { mute: false, skipTo: null });

console.log("Mute/skip checks passed ✅");
