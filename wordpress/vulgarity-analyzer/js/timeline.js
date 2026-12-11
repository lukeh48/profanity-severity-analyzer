// timeline.js — turns raw model segments into data the timeline bar can draw.
// Pure functions only: no DOM, no charts, no YouTube. Data in, data out.

import {
  SEVERITY_RANK, SEVERITY_COLOR, SEVERITY_LABEL,
  MERGE_GAP_SECONDS, MIN_MARKER_WIDTH_PCT,
} from "./constants.js";

// 128.3 -> "02:08". Videos over an hour become "1:02:08".
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// Group flags that are close together.
// Walk through the flags in time order. If a flag starts within `maxGap`
// seconds of where the current group ENDS, it joins the group; otherwise
// it starts a new group. A group's severity = the worst severity inside it.
export function mergeFlags(segments, maxGap = MERGE_GAP_SECONDS) {
  const sorted = [...segments].sort((a, b) => a.start_time - b.start_time); // copy, don't mutate input
  const groups = [];

  for (const seg of sorted) {
    const current = groups[groups.length - 1];
    if (current && seg.start_time - current.end_time <= maxGap) {
      current.end_time = Math.max(current.end_time, seg.end_time);
      current.segments.push(seg);
      if (SEVERITY_RANK[seg.severity] > SEVERITY_RANK[current.severity]) {
        current.severity = seg.severity;
      }
    } else {
      groups.push({
        start_time: seg.start_time,
        end_time: seg.end_time,
        severity: seg.severity,
        segments: [seg],
      });
    }
  }
  return groups;
}

// The main function: segments + video length -> one "marker" per merged group.
// Each marker has everything the UI needs, so the UI doesn't do any math.
// textFor(segment) decides which words to show in the hover text (so the page can censor them).
export function toTimelineMarkers(segments, duration, maxGap = MERGE_GAP_SECONDS, textFor = (s) => s.text) {
  if (!duration || duration <= 0) return [];

  return mergeFlags(segments, maxGap).map((group, i) => {
    const count = group.segments.length;
    const timeLabel = formatTime(group.start_time);
    const severityLabel = SEVERITY_LABEL[group.severity];

    // Position and width as % of the bar. Width has a minimum so tiny
    // flags stay clickable, and we make sure the marker never overflows the bar.
    const rawWidth = ((group.end_time - group.start_time) / duration) * 100;
    const widthPct = Math.max(rawWidth, MIN_MARKER_WIDTH_PCT);
    const positionPct = Math.min((group.start_time / duration) * 100, 100 - widthPct);

    const quotes = group.segments.map((s) => `"${textFor(s)}"`).join(" / ");

    return {
      id: `marker-${i}`,
      startSec: group.start_time,   // what the "Jump" button seeks to
      endSec: group.end_time,
      positionPct,                  // CSS: left: positionPct%
      widthPct,                     // CSS: width: widthPct%
      timeLabel,
      severity: group.severity,
      color: SEVERITY_COLOR[group.severity],
      count,
      tooltip: `${timeLabel} · ${severityLabel}${count > 1 ? ` · ${count} flags` : ""}: ${quotes}`,
      ariaLabel: `${severityLabel} profanity at ${timeLabel}${count > 1 ? `, ${count} flags` : ""}. Jump to this moment.`,
      segments: group.segments,     // kept so the flagged-moments list can reuse it
    };
  });
}

// Evenly spaced labels for the time axis under the bar, e.g. for a 12:40 video
// with count = 5:  00:00, 03:10, 06:20, 09:30, 12:40.
export function timelineTicks(duration, count = 5) {
  if (!(duration > 0) || count < 2) return [];
  return Array.from({ length: count }, (_, i) => {
    const seconds = (duration * i) / (count - 1);
    return { positionPct: (i / (count - 1)) * 100, seconds, label: formatTime(seconds) };
  });
}
