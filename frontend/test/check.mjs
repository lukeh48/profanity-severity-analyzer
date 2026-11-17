// Quick sanity check: run with `node test/check.mjs`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toTimelineMarkers, formatTime, timelineTicks } from "../js/timeline.js";
import { computeStats, isSuitableFor } from "../js/stats.js";

const data = JSON.parse(readFileSync(new URL("../data/sample_analysis.json", import.meta.url)));

assert.equal(formatTime(128.3), "02:08");
assert.equal(formatTime(3728), "1:02:08");

const markers = toTimelineMarkers(data.segments, data.duration);
assert.equal(markers.length, 8);                 // 11 flags -> 8 markers after merging
assert.equal(markers[2].count, 3);               // the 02:08 cluster
assert.equal(markers[2].severity, "strong");     // worst severity wins

const all = computeStats(data.segments, data.duration, "mild");
assert.deepEqual(all.countsBySeverity, { mild: 6, strong: 4, severe: 1 });
assert.equal(all.weightedScore, 17);
assert.deepEqual(all.minuteBuckets.map((b) => b.total), [3, 0, 3, 1, 1, 1, 1, 1, 0]);
assert.equal(all.verdict, "Adults");             // has a severe flag

const strong = computeStats(data.segments, data.duration, "strong");
assert.equal(strong.totalFlags, 5);

const severeOnly = computeStats(data.segments, data.duration, "severe");
assert.equal(severeOnly.totalFlags, 1);

assert.equal(computeStats([], 120).verdict, "Kids");
assert.equal(isSuitableFor("Adults", "Teens"), true);
assert.equal(isSuitableFor("Kids", "Teens"), false);

// Time-axis labels: a 12:40 video gets five evenly spaced ticks
assert.deepEqual(timelineTicks(760).map((t) => t.label), ["00:00", "03:10", "06:20", "09:30", "12:40"]);
assert.deepEqual(timelineTicks(760).map((t) => t.positionPct), [0, 25, 50, 75, 100]);
assert.deepEqual(timelineTicks(0), []);

console.log("All checks passed ✅");
console.log("markers:", markers.map((m) => `${m.timeLabel} ${m.severity} x${m.count} @${m.positionPct.toFixed(1)}%`));
console.log("stats  :", { ...all, segments: undefined, minuteBuckets: undefined });
