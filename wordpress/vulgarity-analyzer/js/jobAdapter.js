// jobAdapter.js — the bridge between the server's "job" JSON and our page.
//   describeJob(job)    -> what to SHOW while a job is moving (status text, progress bar)
//   jobToAnalysis(job)  -> the object our timeline, stats, and charts use, once the job is done
// Pure functions: no fetch, no page code, so they're easy to test.
//
// The shape of a QUEUED job comes from a real response. The shapes for the other
// statuses (processing, done, failed) come from the Video Rater API document, so
// check them against a real finished job when you have one.

import { validateAnalysis } from "./validate.js";

// The worker polls about every 5 seconds. If it hasn't been seen for longer than
// this, tell the person it may not be running.
const WORKER_OFFLINE_AFTER_SECONDS = 120;

const clamp01 = (n) => Math.max(0, Math.min(1, n));

// 403637 -> "112 h", 600 -> "10 min", 30 -> "30 s"  (same style as the server's own page)
export function formatAge(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

// What should the page say about this job right now?
//   phase        : uploading | waiting | extracting | processing | censoring | done | failed | unknown
//   label/detail : text to show
//   progress     : 0 to 1 for a progress bar, or null when there's nothing to measure
//   resultsReady : the flagged words are final, so the results can be drawn
//   isFinal      : stop polling the server
//   isError      : show it as an error
export function describeJob(job) {
  const result = job.result ?? {};
  const base = {
    phase: "unknown", label: "Checking status...", detail: "",
    progress: null, resultsReady: false, isFinal: false, isError: false,
  };

  switch (job.status) {
    case "uploading": {
      const progress = job.size > 0 ? clamp01((job.received ?? 0) / job.size) : null;
      return { ...base, phase: "uploading", label: "Uploading video...", progress };
    }

    case "queued": {
      // Right after upload the server is still pulling the audio out of the video.
      if (job.stage === "extracting") {
        return { ...base, phase: "extracting", label: "Extracting audio..." };
      }
      let detail = Number.isFinite(job.queue_position) ? `Position ${job.queue_position} in line.` : "";
      if (Number.isFinite(job.worker_seen) && job.worker_seen > WORKER_OFFLINE_AFTER_SECONDS) {
        detail += ` The analyzer was last seen ${formatAge(job.worker_seen)} ago, so it may not be running.`;
      }
      return { ...base, phase: "waiting", label: "Waiting for the analyzer", detail: detail.trim() };
    }

    case "processing":
      return {
        ...base, phase: "processing", label: "Analyzing audio...",
        detail: typeof result.message === "string" ? result.message : "",
        progress: Number.isFinite(result.progress) ? clamp01(result.progress) : null,
      };

    case "done":
      // "done" means the flagged words are final. While censoring is true, the server
      // is still making the bleeped copy, so we keep polling for that.
      return job.censoring
        ? { ...base, phase: "censoring", label: "Making the censored video...", resultsReady: true }
        : { ...base, phase: "done", label: "Analysis complete", resultsReady: true, isFinal: true };

    case "failed":
      return {
        ...base, phase: "failed", label: "Analysis failed", isFinal: true, isError: true,
        detail: typeof result.error === "string" && result.error
          ? result.error
          : "The server couldn't analyze this video. It may have no audio track.",
      };

    default:
      return base; // unknown status: keep polling, say nothing alarming
  }
}

// One segment from the server -> one segment in OUR format.
//   start -> start_time, end -> end_time
//   text is the surrounding phrase if the worker sends one, otherwise just the flagged word
//   severity (and optional confidence / context / word) must be added by the worker
function toSegment(raw) {
  const segment = {
    start_time: raw.start,
    end_time: raw.end,
    text: raw.text ?? raw.word ?? "",
    severity: raw.severity,
  };
  if (raw.confidence !== undefined) segment.confidence = raw.confidence;
  if (typeof raw.word === "string") segment.word = raw.word;     // lets the page censor the phrase
  if (raw.context !== undefined) segment.context = raw.context;
  return segment;
}

// A finished job -> the analysis object the rest of the page uses.
// duration: the worker can send it in result.duration. If it doesn't, pass the video
// player's own duration (playerDuration) once the video's metadata has loaded.
// Throws a clear Error if something is missing (validateAnalysis does the checking).
export function jobToAnalysis(job, { playerDuration } = {}) {
  if (job.status !== "done") throw new Error("This job isn't finished yet.");
  const result = job.result ?? {};

  const analysis = {
    video_id: job.key,                       // we use the job key as the id
    duration: Number.isFinite(result.duration) ? result.duration : playerDuration,
    segments: (Array.isArray(result.segments) ? result.segments : []).map(toSegment),
    filename: job.filename,
    video: job.original ? { url: job.original.url, type: job.original.type } : null,
    censoredUrl: null,                       // TODO: where the bleeped copy's URL appears in a finished job
  };
  return validateAnalysis(analysis);
}
