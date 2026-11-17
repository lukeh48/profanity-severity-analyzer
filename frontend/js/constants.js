// constants.js — every shared setting lives here, so you can tweak behaviour
// in ONE place instead of hunting through files.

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

// ONE shared color scheme for the timeline, badges, and every chart.
// Chosen for a DARK page: bright colors that stand out against dark blue-gray.
// They also differ in lightness (yellow is lightest, pink-red is darkest), which
// helps people with red/green color blindness tell them apart.
// To go back to a light page, use the same shades as git history (dark red severe, etc.).
export const SEVERITY_COLOR = {
  mild: "#FFD43B",   // yellow
  strong: "#FF922B", // orange
  severe: "#FF5C8A", // pink-red
  none: "#8A94A0",   // gray (only used by model-evaluation charts)
};

// Text color to use ON TOP of each severity color (badges and chips).
// All the colors above are bright, so dark text is readable on every one.
export const SEVERITY_TEXT_COLOR = {
  mild: "#121820",
  strong: "#121820",
  severe: "#121820",
  none: "#121820",
};

// Flags closer together than this (seconds) are merged into one marker.
export const MERGE_GAP_SECONDS = 5;

// Even a 1-second flag in a 1-hour video must be wide enough to see and click.
export const MIN_MARKER_WIDTH_PCT = 0.8;

// The sensitivity slider has one stop per entry (position 0, 1, 2).
// "value" is what stats.js understands; "label" is what people read.
export const SENSITIVITY_LEVELS = [
  { value: "mild",   label: "Mild and up" },
  { value: "strong", label: "Strong and up" },
  { value: "severe", label: "Severe only" },
];

// What the "when flagged moments play" radio buttons can be set to.
// "badge" is the text shown on top of the video (null = no badge).
export const PLAYBACK_MODES = {
  none: { badge: null },
  mute: { badge: "Muting flagged moments" },
  skip: { badge: "Skipping flagged moments" },
};

// Audience thresholds, ordered from STRICTEST to most relaxed.
// A video's verdict is the first audience whose limits it stays under.
//   maxSevere         : most severe flags allowed
//   maxScorePerMinute : most weighted-score points per minute allowed
//   phrase            : how the audience reads in a sentence ("Not for kids")
//   rating            : the sentence shown when this audience is the VERDICT
// These numbers are placeholders: tune them with your team.
export const AUDIENCES = [
  { name: "Kids",      phrase: "kids",          rating: "Safe for all audiences.",
    maxSevere: 0,        maxScorePerMinute: 0 },
  { name: "Teens",     phrase: "teens",         rating: "Fine for teens and older viewers.",
    maxSevere: 0,        maxScorePerMinute: 0.5 },
  { name: "Workplace", phrase: "the workplace", rating: "Fine for workplaces and adult viewers.",
    maxSevere: 0,        maxScorePerMinute: 1.5 },
  { name: "Adults",    phrase: "adults",        rating: "Adults only.",
    maxSevere: Infinity, maxScorePerMinute: Infinity },
];
