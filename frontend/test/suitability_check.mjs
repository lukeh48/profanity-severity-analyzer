// Run with `node test/suitability_check.mjs`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeStats } from "../js/stats.js";
import { describeSuitability } from "../js/suitability.js";

const data = JSON.parse(readFileSync(new URL("../data/sample_analysis.json", import.meta.url)));
const all = computeStats(data.segments, data.duration, "mild");

// Sample video has a severe flag -> adults only
let info = describeSuitability(all, "Teens");
assert.equal(info.suitable, false);
assert.equal(info.headline, "Not for teens");
assert.equal(info.detail, "Adults only. Contains severe, strong, and mild language.");
assert.deepEqual(info.chips.map((c) => c.label), ["6 mild", "4 strong", "1 severe"]);
assert.equal(info.note, null);

info = describeSuitability(all, "Adults");
assert.equal(info.headline, "Suitable for adults");
assert.equal(describeSuitability(all, "Workplace").headline, "Not for the workplace");

// A clean video is fine for everyone
const clean = computeStats([], 120, "mild");
info = describeSuitability(clean, "Kids");
assert.equal(info.headline, "Suitable for kids");
assert.equal(info.detail, "Safe for all audiences. No flagged language found.");
assert.deepEqual(info.chips, []);

// A little mild language over 10 minutes (3 points, over the kids allowance of 2): OK for teens, not for kids
const mildOnly = computeStats(
  [{ start_time: 10, end_time: 11, text: "x", severity: "mild" },
   { start_time: 300, end_time: 301, text: "x", severity: "mild" },
   { start_time: 500, end_time: 501, text: "x", severity: "mild" }], 600, "mild");
assert.equal(mildOnly.verdict, "Teens");
assert.equal(describeSuitability(mildOnly, "Kids").headline, "Not for kids");
assert.equal(describeSuitability(mildOnly, "Teens").headline, "Suitable for teens");
assert.equal(describeSuitability(mildOnly, "Teens").detail, "Fine for teens and older viewers. Contains mild language.");

// Allowed score = the LARGER of a fixed allowance and (rate x minutes), so short clips get the allowance
// and long videos get the rate, with no jump in between. Points: mild 1, strong 2, severe 3.
// Kids also allow no strong words at all. Allowances: Kids 2, Teens 4, Workplace 6. Rates per minute: Kids 0.1, Teens 0.5, Workplace 1.5.
const flags = (mild, strong, severe) => [
  ...Array(mild).fill({ start_time: 1, end_time: 2, text: "x", severity: "mild" }),
  ...Array(strong).fill({ start_time: 1, end_time: 2, text: "x", severity: "strong" }),
  ...Array(severe).fill({ start_time: 1, end_time: 2, text: "x", severity: "severe" }),
];
const verdict = (m, st, sv, seconds) => computeStats(flags(m, st, sv), seconds, "mild").verdict;
assert.equal(verdict(1, 0, 0, 30), "Kids");          // one mild word in a 30-second clip is fine for kids
assert.equal(verdict(2, 0, 0, 30), "Kids");          // two mild: exactly the kids allowance (2 points)
assert.equal(verdict(0, 1, 0, 60), "Teens");         // one strong word: never for kids, even though 2 points fits the allowance
assert.equal(verdict(0, 1, 0, 40 * 60), "Teens");    // ...and however long the video is
assert.equal(verdict(3, 0, 0, 30), "Teens");         // 3 points: over the kids allowance
assert.equal(verdict(0, 2, 0, 90), "Teens");         // a couple of strong ones: teens (4 points)
assert.equal(verdict(0, 3, 0, 90), "Workplace");     // 6 points: workplace
assert.equal(verdict(0, 4, 0, 90), "Adults");        // 8 points: over everything but adults
assert.equal(verdict(0, 0, 1, 30), "Adults");        // any severe word: adults, however short
assert.equal(verdict(1, 0, 0, 5 * 60), "Kids");      // 5 min, 1 mild
assert.equal(verdict(3, 0, 0, 10 * 60), "Teens");    // 10 min, 3 mild: kids may have max(2, 0.1 x 10) = 2 points
assert.equal(verdict(3, 0, 0, 40 * 60), "Kids");     // 40 min, 3 mild: kids may have max(2, 0.1 x 40) = 4 points
assert.equal(verdict(0, 2, 0, 22 * 60), "Teens");    // 22 min, 2 strong (4 points): kids may have 2.2
assert.equal(verdict(0, 6, 0, 22 * 60), "Workplace");
assert.equal(verdict(1, 0, 0, 0), "Kids");           // length unknown: only the allowance counts
// No jump at any length: the same flags give the same verdict just under and just over 2 minutes
assert.equal(computeStats(flags(0, 2, 0), 119, "mild").verdict, "Teens");
assert.equal(computeStats(flags(0, 2, 0), 121, "mild").verdict, "Teens");

// Hiding flags with the slider is mentioned, so a "clean" result isn't misleading
const severeOnly = computeStats(data.segments, data.duration, "severe");
assert.equal(describeSuitability(severeOnly, "Teens").note, "Sensitivity: Severe only.");
assert.deepEqual(describeSuitability(severeOnly, "Teens").chips.map((c) => c.label), ["1 severe"]);

// Unknown audience falls back to the strictest
assert.equal(describeSuitability(all, "Nonsense").headline, "Not for kids");

console.log("Suitability checks passed ✅");
