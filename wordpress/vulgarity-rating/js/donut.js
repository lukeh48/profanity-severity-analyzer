// donut.js — the geometry of the ring chart, as plain numbers (render code draws them).
// Each severity is a coloured arc of one circle. A circle's outline can be drawn as a dashed line:
// "dash length" = how much is drawn, the rest is gap, and an "offset" slides where drawing starts.
// So an arc is just { length, offset } along the circle's circumference.

import { SEVERITY_ORDER } from "./analyzer.js";

export const DONUT = { size: 120, radius: 46, stroke: 16 };   // in SVG units (the picture is scaled by CSS)
const GAP = 1.2;                                              // a thin gap between neighbouring arcs

// counts: {mild, strong, severe} -> [{severity, count, fraction, length, offset}, ...]
// Only severities with a count above 0 get an arc. Arcs run clockwise from 12 o'clock (the circle is rotated by the drawing code).
export function donutArcs(counts, radius = DONUT.radius) {
  const circumference = 2 * Math.PI * radius;
  const total = SEVERITY_ORDER.reduce((n, s) => n + (counts[s] || 0), 0);
  if (total === 0) return [];
  const present = SEVERITY_ORDER.filter((s) => counts[s] > 0);
  const gap = present.length > 1 ? GAP : 0;
  let start = 0;
  return present.map((severity) => {
    const fraction = counts[severity] / total;
    const span = fraction * circumference;
    const arc = { severity, count: counts[severity], fraction, length: Math.max(span - gap, 0.5), offset: start === 0 ? 0 : -start };
    start += span;
    return arc;
  });
}
