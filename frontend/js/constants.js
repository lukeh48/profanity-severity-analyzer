// constants.js — every "magic number" and shared setting lives here,
// so you can tweak behaviour in ONE place instead of hunting through files.

// Severity levels from least to most serious.
// "severe" (label 3 in the model notebook) covers the worst content:
// slurs, identity-based hate, etc.
export const SEVERITY_ORDER = ["mild", "strong", "severe"];

// Rank is used to COMPARE severities (is "strong" worse than "mild"?).
export const SEVERITY_RANK = { mild: 1, strong: 2, severe: 3 };

// Weight is used for the severity-weighted score.
// (Same numbers as rank today, but kept separate so you can change one without the other.)
export const SEVERITY_WEIGHT = { mild: 1, strong: 2, severe: 3 };

export const SEVERITY_LABEL = { none: "None", mild: "Mild", strong: "Strong", severe: "Severe" };

// ONE shared color scheme for the timeline AND every chart.
// These are chosen to read well on a DARK background; we'll re-check
// contrast once we build the UI. Never rely on color alone: the UI will
// also show the text label.
export const SEVERITY_COLOR = {
  mild: "#FFD43B",   // yellow
  strong: "#FF922B", // orange
  severe: "#F03E7B",   // pink-red
  none: "#868E96",   // gray (only used by model-evaluation charts)
};

// Flags closer together than this (seconds) are merged into one marker.
export const MERGE_GAP_SECONDS = 5;

// Even a 1-second flag in a 1-hour video must be wide enough to click.
export const MIN_MARKER_WIDTH_PCT = 0.6;

// Audience thresholds, ordered from STRICTEST to most relaxed.
// A video's verdict is the first audience whose limits it stays under.
//   maxSevere          : most severe flags allowed
//   maxScorePerMinute : most weighted-score points per minute allowed
// These numbers are placeholders: tune them with your team.
export const AUDIENCES = [
  { name: "Kids",      maxSevere: 0,        maxScorePerMinute: 0 },
  { name: "Teens",     maxSevere: 0,        maxScorePerMinute: 0.5 },
  { name: "Workplace", maxSevere: 0,        maxScorePerMinute: 1.5 },
  { name: "Adults",    maxSevere: Infinity, maxScorePerMinute: Infinity },
];
