// summary.js — turns a finished analysis into the few numbers this plugin shows.
// Pure functions (no page, no network), so they are easy to test.

import { AUDIENCES, SEVERITY_ORDER, getVerdict, countBySeverity, weightedScore } from "./analyzer.js";

// segments: [{severity, start_time, end_time, ...}], duration: seconds.
// Every flag counts (the Analyzer's "Mild and up" setting): a rating shouldn't depend on a slider.
export function summarize(segments, duration) {
  const counts = countBySeverity(segments);
  const score = weightedScore(segments);
  return { counts, score, total: segments.length, duration, ...rate(counts, score, duration) };
}

// The rating from the three numbers we keep. Used for new results AND for saved ones, so that
// if the team changes the audience limits, the saved list is re-rated instead of showing old answers.
export function rate(counts, score, duration) {
  const verdict = getVerdict(counts, score, duration);
  const names = AUDIENCES.map((a) => a.name);
  return {
    verdict,
    rating: AUDIENCES.find((a) => a.name === verdict).rating,
    // For each audience: is this video fine for them? (Yes when the verdict is as relaxed or more relaxed than them.)
    audiences: AUDIENCES.map((a) => ({ name: a.name, phrase: a.phrase, ok: names.indexOf(verdict) <= names.indexOf(a.name) })),
  };
}

// "12 flagged moments: 8 mild, 3 strong, 1 severe" (for screen readers and plain text)
export function describeCounts(counts) {
  const total = SEVERITY_ORDER.reduce((n, s) => n + counts[s], 0);
  if (total === 0) return "No flagged moments";
  const parts = SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${s}`);
  return `${total} flagged ${total === 1 ? "moment" : "moments"}: ${parts.join(", ")}`;
}

// 754 -> "12:34", 3725 -> "1:02:05"
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

// The worker should send the video's length. If it ever doesn't, the end of the last flag is
// the best guess we have (there is no video player on this page to ask).
export function durationFor(job, segments) {
  const sent = job?.result?.duration;
  if (Number.isFinite(sent) && sent > 0) return sent;
  const lastEnd = segments.reduce((max, s) => Math.max(max, s.end_time ?? 0), 0);
  return Math.max(1, Math.ceil(lastEnd));
}
