// stats.js — all the numbers: filtering, counts, per-minute buckets, score, verdict.
// Pure functions: give them data, get numbers back.
// IMPORTANT ORDER: filter by sensitivity FIRST, then compute stats on what's left.

import { SEVERITY_ORDER, SEVERITY_RANK, SEVERITY_WEIGHT, AUDIENCES } from "./constants.js";

// Sensitivity slider. level = the LOWEST severity to keep:
//   "mild"   -> mild + strong + severe
//   "strong" -> strong + severe
//   "severe" -> severe only
export function filterBySensitivity(segments, level = "mild") {
  const minRank = SEVERITY_RANK[level];
  return segments.filter((s) => SEVERITY_RANK[s.severity] >= minRank);
}

// { mild: 6, strong: 4, severe: 1 } — always includes all three keys, even at 0,
// so charts never have to worry about a missing key.
export function countBySeverity(segments) {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((sev) => [sev, 0]));
  for (const s of segments) counts[s.severity] += 1;
  return counts;
}

// Flags per minute of VIDEO (not per minute that had flags).
export function flagsPerMinute(segments, duration) {
  if (!duration || duration <= 0) return 0;
  return segments.length / (duration / 60);
}

// One bucket per minute of video, INCLUDING empty ones (so the bar chart has no gaps).
// Bucket index = floor(start_time / 60). Each bucket also splits by severity,
// which lets the chart show stacked bars later.
export function minuteBuckets(segments, duration) {
  const numMinutes = Math.max(1, Math.ceil(duration / 60));
  const buckets = Array.from({ length: numMinutes }, (_, minute) => ({
    minute,
    label: `${minute}:00`,
    mild: 0, strong: 0, severe: 0, total: 0,
  }));

  for (const s of segments) {
    // Math.min guards against bad data (a start_time past the end of the video).
    const idx = Math.min(Math.floor(s.start_time / 60), numMinutes - 1);
    buckets[idx][s.severity] += 1;
    buckets[idx].total += 1;
  }
  return buckets;
}

// mild=1, strong=2, severe=3, summed.
export function weightedScore(segments) {
  return segments.reduce((sum, s) => sum + SEVERITY_WEIGHT[s.severity], 0);
}

// Walk the audiences strictest -> most relaxed; return the first one whose
// limits the video stays under. "Kids" means safe for everyone; "Adults" means adults only.
// A video's score may be up to the LARGER of the audience's fixed allowance and its per-minute rate
// times the video's length, so short clips get the allowance and long videos get the rate.
// Some audiences also cap a whole severity outright (Kids: no strong words at all, however long the video).
export function getVerdict(counts, score, duration) {
  const minutes = duration > 0 ? duration / 60 : 0;          // length unknown -> only the allowance counts
  for (const a of AUDIENCES) {
    const allowedScore = Math.max(a.maxScoreShort, minutes > 0 ? a.maxScorePerMinute * minutes : 0);
    if (counts.severe <= a.maxSevere && counts.strong <= a.maxStrong && score <= allowedScore) return a.name;
  }
  return AUDIENCES[AUDIENCES.length - 1].name;
}

// For the dropdown: is the video OK for the audience the user picked?
// OK if the picked audience is as relaxed as the verdict, or more.
export function isSuitableFor(selectedAudience, verdict) {
  const names = AUDIENCES.map((a) => a.name);
  return names.indexOf(selectedAudience) >= names.indexOf(verdict);
}

// One call that does everything, in the right order. The UI will call this
// whenever the slider changes.
export function computeStats(allSegments, duration, sensitivity = "mild") {
  const segments = filterBySensitivity(allSegments, sensitivity); // 1. filter first
  const countsBySeverity = countBySeverity(segments);
  const score = weightedScore(segments);
  const scorePerMinute = duration > 0 ? score / (duration / 60) : 0;

  return {
    sensitivity,
    segments,                                   // the filtered list (timeline + list use this)
    totalFlags: segments.length,
    countsBySeverity,
    flagsPerMinute: flagsPerMinute(segments, duration),
    minuteBuckets: minuteBuckets(segments, duration),
    weightedScore: score,
    scorePerMinute,
    verdict: getVerdict(countsBySeverity, score, duration),
  };
}
