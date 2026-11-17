// Run with `node test/validate_check.mjs`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateAnalysis } from "../js/validate.js";

const sample = JSON.parse(readFileSync(new URL("../data/sample_analysis.json", import.meta.url)));
const clone = () => structuredClone(sample);

// The sample data must pass
assert.equal(validateAnalysis(clone()).segments.length, 11);

// A clean video (no flags) is valid
assert.doesNotThrow(() => validateAnalysis({ video_id: "abc", duration: 60, segments: [] }));

// confidence is optional
const noConf = clone(); delete noConf.segments[0].confidence;
assert.doesNotThrow(() => validateAnalysis(noConf));

// Each of these should throw with a helpful message
function expectError(mutate, pattern) {
  const d = clone(); mutate(d);
  assert.throws(() => validateAnalysis(d), pattern);
}
expectError((d) => { d.duration = 0; },                    /duration/);
expectError((d) => { d.duration = "487"; },                /duration/);
expectError((d) => { delete d.video_id; },                 /video_id/);
expectError((d) => { d.segments = "nope"; },               /segments list/);
expectError((d) => { d.segments[2].severity = "slur"; },   /segments\[2\]\.severity/);   // old name is now invalid
expectError((d) => { d.segments[0].start_time = -1; },     /segments\[0\]\.start_time/);
expectError((d) => { d.segments[1].end_time = 1; },        /segments\[1\]\.end_time/);
expectError((d) => { d.segments[3].text = 5; },            /segments\[3\]\.text/);
expectError((d) => { d.segments[4].confidence = 1.5; },    /segments\[4\]\.confidence/);
assert.throws(() => validateAnalysis(null), /object/);
expectError((d) => { d.segments[5].context = 7; },      /segments\[5\]\.context/);
// context is optional
const noCtx = clone(); delete noCtx.segments[0].context;
assert.doesNotThrow(() => validateAnalysis(noCtx));


console.log("Validation checks passed ✅");
