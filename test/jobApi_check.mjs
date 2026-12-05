// Run with `node test/jobApi_check.mjs`
import assert from "node:assert/strict";
import { parseJobInput, pollIntervalMs, demoJobAt, DEMO_KEY } from "../js/jobApi.js";
import { describeJob, jobToAnalysis } from "../js/jobAdapter.js";
import { computeStats } from "../js/stats.js";
import { toTimelineMarkers } from "../js/timeline.js";

const KEY = "b1e327e87c2beeffd6132d734e2beb17";

// ----- parseJobInput: the key, in every form people will paste it -----
for (const good of [
  KEY,
  KEY.toUpperCase(),
  `  ${KEY}  `,
  `http://100.104.49.87/video-rater/?job=${KEY}`,
  `100.104.49.87/video-rater/?job=${KEY}`,                          // no http://
  `http://100.104.49.87/wp-content/uploads/video-rater/${KEY}/input.mp4`,
  `http://100.104.49.87/wp-json/rater/v1/jobs/${KEY}`,
]) assert.equal(parseJobInput(good), KEY, `should accept: ${good}`);

assert.equal(parseJobInput("demo"), DEMO_KEY);
assert.equal(parseJobInput("DEMO"), DEMO_KEY);
assert.equal(parseJobInput("http://localhost:5500/index.html?job=demo"), DEMO_KEY);

for (const bad of ["", "   ", "hello", "abc123", KEY.slice(1), KEY + "0",
                   "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "http://x.com/?job=nope", null, undefined, 42]) {
  assert.equal(parseJobInput(bad), null, `should reject: ${JSON.stringify(bad)}`);
}

// ----- the demo job walks through the real statuses, in order -----
const base = "http://localhost:5500/index.html?job=demo";
const phases = [0, 3, 5, 9].map((t) => describeJob(demoJobAt(t, base)).phase);
assert.deepEqual(phases, ["waiting", "extracting", "processing", "done"]);
const mid = demoJobAt(6, base);
assert.equal(describeJob(mid).progress, 0.5);

// its video lives next to the page, whatever folder the page is in
assert.equal(demoJobAt(0, base).original.url, "http://localhost:5500/data/demo/demo.webm");
assert.equal(
  demoJobAt(0, "http://100.104.49.87/wp-content/plugins/vulgarity-analyzer/index.html?job=demo").original.url,
  "http://100.104.49.87/wp-content/plugins/vulgarity-analyzer/data/demo/demo.webm");

// the finished demo converts cleanly, when the video player supplies the duration
const done = demoJobAt(9, base);
assert.throws(() => jobToAnalysis(done), /duration/);               // no duration from the "worker"
const analysis = jobToAnalysis(done, { playerDuration: 40 });
assert.equal(analysis.segments.length, 5);
assert.equal(computeStats(analysis.segments, 40).countsBySeverity.severe, 1);
assert.equal(toTimelineMarkers(analysis.segments, 40).length, 4);   // the two flags near 15 s merge

assert.equal(pollIntervalMs(DEMO_KEY), 1000);
assert.equal(pollIntervalMs(KEY), 3000);

console.log("Job API checks passed ✅");
