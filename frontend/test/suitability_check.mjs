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

// A little mild language over 10 minutes: OK for teens, not for kids
const mildOnly = computeStats(
  [{ start_time: 10, end_time: 11, text: "x", severity: "mild" },
   { start_time: 300, end_time: 301, text: "x", severity: "mild" }], 600, "mild");
assert.equal(mildOnly.verdict, "Teens");
assert.equal(describeSuitability(mildOnly, "Kids").headline, "Not for kids");
assert.equal(describeSuitability(mildOnly, "Teens").headline, "Suitable for teens");
assert.equal(describeSuitability(mildOnly, "Teens").detail, "Fine for teens and older viewers. Contains mild language.");

// Hiding flags with the slider is mentioned, so a "clean" result isn't misleading
const severeOnly = computeStats(data.segments, data.duration, "severe");
assert.equal(describeSuitability(severeOnly, "Teens").note, "Sensitivity: Severe only.");
assert.deepEqual(describeSuitability(severeOnly, "Teens").chips.map((c) => c.label), ["1 severe"]);

// Unknown audience falls back to the strictest
assert.equal(describeSuitability(all, "Nonsense").headline, "Not for kids");

console.log("Suitability checks passed ✅");
