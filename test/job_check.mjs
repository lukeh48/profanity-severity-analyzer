// Run with `node test/job_check.mjs`
// job_queued.json is a REAL response (key replaced). The other jobs below are built
// from the Video Rater API document, not from real responses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeJob, jobToAnalysis, formatAge } from "../js/jobAdapter.js";
import { computeStats } from "../js/stats.js";
import { toTimelineMarkers } from "../js/timeline.js";

const real = JSON.parse(readFileSync(new URL("./fixtures/job_queued.json", import.meta.url)));

// ----- formatAge: same style as the server's own page -----
assert.equal(formatAge(30), "30 s");
assert.equal(formatAge(600), "10 min");
assert.equal(formatAge(403637), "112 h");
assert.equal(formatAge(null), "");

// ----- the real queued job -----
let s = describeJob(real);
assert.equal(s.phase, "waiting");
assert.equal(s.label, "Waiting for the analyzer");
assert.equal(s.detail, "Position 2 in line. The analyzer was last seen 112 h ago, so it may not be running.");
assert.equal(s.resultsReady, false);
assert.equal(s.isFinal, false);

// analyzer recently seen -> no warning
assert.equal(describeJob({ ...real, worker_seen: 4, queue_position: 1 }).detail, "Position 1 in line.");
// unknown worker_seen -> no claim either way
assert.equal(describeJob({ ...real, worker_seen: null }).detail, "Position 2 in line.");

// ----- other statuses -----
s = describeJob({ status: "uploading", size: 200, received: 50 });
assert.equal(s.phase, "uploading"); assert.equal(s.progress, 0.25);

s = describeJob({ ...real, stage: "extracting" });
assert.equal(s.phase, "extracting"); assert.equal(s.label, "Extracting audio...");

s = describeJob({ status: "processing", result: { progress: 0.5, message: "Transcribing" } });
assert.equal(s.phase, "processing"); assert.equal(s.progress, 0.5); assert.equal(s.detail, "Transcribing");
assert.equal(describeJob({ status: "processing", result: { progress: 7 } }).progress, 1); // clamped

s = describeJob({ status: "done", censoring: true, result: {} });
assert.equal(s.phase, "censoring"); assert.equal(s.resultsReady, true); assert.equal(s.isFinal, false);

s = describeJob({ status: "done", censoring: false, result: {} });
assert.equal(s.phase, "done"); assert.equal(s.resultsReady, true); assert.equal(s.isFinal, true);

s = describeJob({ status: "failed", result: { error: "ValueError('no audio')" } });
assert.equal(s.phase, "failed"); assert.equal(s.isError, true); assert.equal(s.detail, "ValueError('no audio')");
assert.match(describeJob({ status: "failed", result: {} }).detail, /no audio track/);

assert.equal(describeJob({ status: "something-new" }).phase, "unknown");
assert.equal(describeJob({ status: "something-new" }).isFinal, false);

// ----- converting a finished job -----
const doneJob = {
  ...real, status: "done", censoring: false, queue_position: null,
  result: {
    rating: "R", duration: 487,
    segments: [
      { start: 12.2, end: 13.0, word: "f***", text: "oh f*** I forgot to hit record", severity: "strong", confidence: 0.9, context: "exclamation" },
      { start: 47.0, end: 47.6, word: "damn", severity: "mild" },
    ],
  },
};
const analysis = jobToAnalysis(doneJob);
assert.equal(analysis.video_id, real.key);
assert.equal(analysis.duration, 487);
assert.deepEqual(analysis.segments[0], {
  start_time: 12.2, end_time: 13.0, text: "oh f*** I forgot to hit record",
  severity: "strong", confidence: 0.9, word: "f***", context: "exclamation",
});
assert.equal(analysis.segments[1].text, "damn");                    // no phrase sent -> falls back to the word
assert.equal("confidence" in analysis.segments[1], false);           // optional keys are left out, not set to undefined
assert.equal(analysis.video.type, "video/mp4");
assert.match(analysis.video.url, /\/input\.mp4$/);

// the converted result works with the rest of our code
assert.equal(computeStats(analysis.segments, analysis.duration).totalFlags, 2);
assert.equal(toTimelineMarkers(analysis.segments, analysis.duration).length, 2);

// a clean video (worker sent no segments) is valid
const clean = jobToAnalysis({ ...doneJob, result: { duration: 60 } });
assert.equal(clean.segments.length, 0);

// duration can come from the video player instead
const noDuration = { ...doneJob, result: { ...doneJob.result, duration: undefined } };
assert.throws(() => jobToAnalysis(noDuration), /duration/);
assert.equal(jobToAnalysis(noDuration, { playerDuration: 12.5 }).duration, 12.5);

// problems give clear errors
assert.throws(() => jobToAnalysis(real), /finished/);                // still queued
const noSeverity = structuredClone(doneJob); delete noSeverity.result.segments[0].severity;
assert.throws(() => jobToAnalysis(noSeverity), /segments\[0\]\.severity/);
const oldName = structuredClone(doneJob); oldName.result.segments[0].severity = "slur";
assert.throws(() => jobToAnalysis(oldName), /severity/);

console.log("Job adapter checks passed ✅");
