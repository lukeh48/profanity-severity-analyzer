// charts.js — reusable chart functions built on Chart.js.
//
// Every chart has TWO functions:
//   buildXxxConfig(data) -> returns a plain settings object (pure, easy to test)
//   createXxxChart(canvas, data) -> draws it on a <canvas> using Chart.js
//
// All colors come from constants.js, so every chart matches the timeline.
// Chart.js is loaded with a <script> tag, so `Chart` is a global variable here.

import { SEVERITY_ORDER, SEVERITY_COLOR, SEVERITY_LABEL } from "./constants.js";

// Colors for chart text/gridlines. These assume the dark card background.
// "outline" is drawn around each bar: it matches the card, so it shows up as a thin
// dark gap that separates neighbouring bars.
export const CHART_THEME = { text: "#E6EAEF", grid: "#3A4452", surface: "#232B36", outline: "#232B36" };

// ---------- 1. Per-minute bar chart ----------
// buckets comes straight from stats.js -> minuteBuckets().
// stacked: true  -> one bar per minute, split into severity colors
// stacked: false -> three side-by-side bars per minute
export function buildMinuteChartConfig(buckets, { stacked = true } = {}) {
  return {
    type: "bar",
    data: {
      labels: buckets.map((b) => b.label),
      // One dataset per severity -> one color per severity.
      datasets: SEVERITY_ORDER.map((sev) => ({
        label: SEVERITY_LABEL[sev],
        data: buckets.map((b) => b[sev]),
        backgroundColor: SEVERITY_COLOR[sev],
        borderColor: CHART_THEME.outline,
        borderWidth: (ctx) => (ctx.raw === 0 ? 0 : 1), // no outline on empty (zero-height) bars
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false, // lets the chart fill its container's height
      scales: {
        x: { stacked, title: { display: true, text: "Minute of video" } },
        y: {
          stacked,
          beginAtZero: true,
          ticks: { precision: 0 }, // whole numbers only (you can't have 1.5 flags)
          title: { display: true, text: "Flags" },
        },
      },
      plugins: { legend: { position: "bottom" } },
    },
  };
}

// ---------- 2. Severity breakdown (doughnut) ----------
// counts looks like { mild: 6, strong: 4, severe: 1 } from stats.js -> countBySeverity().
export function buildSeverityConfig(counts) {
  return {
    type: "doughnut",
    data: {
      labels: SEVERITY_ORDER.map((sev) => SEVERITY_LABEL[sev]),
      datasets: [{
        data: SEVERITY_ORDER.map((sev) => counts[sev] ?? 0), // ?? 0 = "use 0 if missing"
        backgroundColor: SEVERITY_ORDER.map((sev) => SEVERITY_COLOR[sev]),
        borderColor: CHART_THEME.surface, // thin gaps between slices
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" } },
    },
  };
}

// ---------- 3. Class distribution (for model evaluation, later) ----------
// counts looks like { none: 520, mild: 210, strong: 140, severe: 30 }.
// Same colors as everything else; "none" gets gray.
export function buildClassDistributionConfig(counts, order = ["none", ...SEVERITY_ORDER]) {
  return {
    type: "bar",
    data: {
      labels: order.map((k) => SEVERITY_LABEL[k] ?? k),
      datasets: [{
        label: "Samples",
        data: order.map((k) => counts[k] ?? 0),
        backgroundColor: order.map((k) => SEVERITY_COLOR[k]),
        borderColor: CHART_THEME.outline,
        borderWidth: 1,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: "Samples" } },
      },
      plugins: { legend: { display: false } }, // one dataset, so a legend is pointless
    },
  };
}

// ---------- Text summaries (accessibility) ----------
// A <canvas> is just a picture, so screen readers can't read it.
// These return a sentence describing the chart; we use it as the canvas label
// and the UI can also show it as visible text.
export function summarizeMinuteBuckets(buckets) {
  const total = buckets.reduce((sum, b) => sum + b.total, 0);
  if (total === 0) return "No flagged moments in this video.";

  let busiest = buckets[0];
  for (const b of buckets) if (b.total > busiest.total) busiest = b; // first max wins ties
  const empty = buckets.filter((b) => b.total === 0).length;

  return `Flags per minute across ${buckets.length} minutes. Busiest minute: ${busiest.label} ` +
         `with ${busiest.total} flag${busiest.total === 1 ? "" : "s"}. ` +
         `${empty} minute${empty === 1 ? "" : "s"} had no flags.`;
}

export function summarizeSeverity(counts) {
  return "Severity breakdown: " +
    SEVERITY_ORDER.map((sev) => `${counts[sev] ?? 0} ${SEVERITY_LABEL[sev].toLowerCase()}`).join(", ") + ".";
}

// ---------- Drawing ----------
// Shared helper: draws a config on a canvas.
function render(canvas, config, ariaLabel) {
  // Set default text/grid colors once per draw.
  Chart.defaults.color = CHART_THEME.text;
  Chart.defaults.borderColor = CHART_THEME.grid;

  // IMPORTANT: Chart.js refuses to draw on a canvas that already has a chart.
  // When the sensitivity slider changes we re-draw, so destroy the old one first.
  Chart.getChart(canvas)?.destroy();

  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", ariaLabel);
  return new Chart(canvas, config);
}

export function createMinuteChart(canvas, buckets, options) {
  return render(canvas, buildMinuteChartConfig(buckets, options), summarizeMinuteBuckets(buckets));
}

export function createSeverityChart(canvas, counts) {
  return render(canvas, buildSeverityConfig(counts), summarizeSeverity(counts));
}

export function createClassDistributionChart(canvas, counts) {
  const text = "Class distribution: " +
    Object.entries(counts).map(([k, v]) => `${v} ${(SEVERITY_LABEL[k] ?? k).toLowerCase()}`).join(", ") + ".";
  return render(canvas, buildClassDistributionConfig(counts), text);
}
