// muteSkip.js — decides WHEN to mute or skip. Pure functions: no video, no page.
// The player code asks "what should I do at this time?" and applies the answer.

// Mute a little BEFORE a flagged word and a little AFTER it. The player only reports
// its time about 10 times a second, so without the lead a bit of the word could
// slip out. Tune these two numbers if words leak or too much gets muted.
export const LEAD_SECONDS = 0.3;
export const TAIL_SECONDS = 0.15;

// After a skip we land just PAST the window. Videos can't always seek to the exact
// frame, so this small extra keeps us from landing inside the window and skipping again.
export const SKIP_EXTRA_SECONDS = 0.05;

// Flagged segments -> a sorted list of {start, end} windows, with overlapping ones
// merged into one.
export function buildWindows(segments, { lead = LEAD_SECONDS, tail = TAIL_SECONDS } = {}) {
  const raw = segments
    .map((s) => ({ start: Math.max(0, s.start_time - lead), end: s.end_time + tail }))
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const w of raw) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged;
}

// The window that contains time t, or null.
export function windowAt(windows, t) {
  return windows.find((w) => t >= w.start && t < w.end) ?? null;
}

// mode: "none" | "mute" | "skip"
// Returns { mute: true/false, skipTo: seconds or null }
export function decideAction(mode, windows, t) {
  const w = mode === "none" ? null : windowAt(windows, t);
  if (!w) return { mute: false, skipTo: null };
  return mode === "skip"
    ? { mute: false, skipTo: w.end + SKIP_EXTRA_SECONDS }
    : { mute: true, skipTo: null };
}
