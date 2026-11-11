// Run with `node test/charts_check.mjs`. Tests the config builders (no browser needed).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeStats } from "../js/stats.js";
import { SEVERITY_COLOR } from "../js/constants.js";
import {
  buildMinuteChartConfig, buildSeverityConfig, buildClassDistributionConfig,
  summarizeMinuteBuckets, summarizeSeverity,
} from "../js/charts.js";

const data = JSON.parse(readFileSync(new URL("../data/sample_analysis.json", import.meta.url)));
const stats = computeStats(data.segments, data.duration, "mild");

// Minute chart: 9 minutes, 3 severity datasets, colors from the shared scheme
const minute = buildMinuteChartConfig(stats.minuteBuckets);
assert.equal(minute.data.labels.length, 9);
assert.equal(minute.data.datasets.length, 3);
assert.deepEqual(minute.data.datasets[0].data, [3, 0, 1, 1, 0, 0, 0, 1, 0]); // mild per minute
assert.equal(minute.data.datasets[2].backgroundColor, SEVERITY_COLOR.severe);

// Severity chart
const sev = buildSeverityConfig(stats.countsBySeverity);
assert.deepEqual(sev.data.datasets[0].data, [6, 4, 1]);

// Missing keys fall back to 0 instead of crashing
assert.deepEqual(buildSeverityConfig({ mild: 2 }).data.datasets[0].data, [2, 0, 0]);

// Class distribution includes "none" in gray
const dist = buildClassDistributionConfig({ none: 50, mild: 20, strong: 10, severe: 2 });
assert.deepEqual(dist.data.labels, ["None", "Mild", "Strong", "Severe"]);
assert.equal(dist.data.datasets[0].backgroundColor[0], SEVERITY_COLOR.none);

// Text summaries
assert.equal(summarizeMinuteBuckets(computeStats([], 120).minuteBuckets), "No flagged moments in this video.");
console.log(summarizeMinuteBuckets(stats.minuteBuckets));
console.log(summarizeSeverity(stats.countsBySeverity));
console.log("Chart config checks passed ✅");
