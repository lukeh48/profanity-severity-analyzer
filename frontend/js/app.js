// app.js — connects everything. It keeps the page's STATE (what the person has
// chosen), and whenever something changes it recalculates and redraws.
// The calculations live in stats.js / timeline.js / suitability.js, the drawing
// helpers in render.js and charts.js; this file just calls them in order.

import { extractVideoId } from "./videoUrl.js";
import { loadAnalysis, USE_DUMMY_DATA } from "./api.js";
import { computeStats } from "./stats.js";
import { toTimelineMarkers, timelineTicks, formatTime } from "./timeline.js";
import { describeSuitability } from "./suitability.js";
import { createMinuteChart, summarizeMinuteBuckets } from "./charts.js";
import { seekTo, getCurrentTime, onTimeChange } from "./playback.js";
import { SENSITIVITY_LEVELS, AUDIENCES, PLAYBACK_MODES } from "./constants.js";
import {
  renderAudienceOptions, renderSensitivityTicks, setActiveTick, renderLegend,
  renderTimeline, renderMoments, renderSuitability,
} from "./render.js";

// DEV CONVENIENCE: while using sample data, load it as soon as the page opens
// so you can see the full layout. Set to false to start with an empty page.
const AUTO_LOAD_SAMPLE = true;
const SAMPLE_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

// Wording lives in one place so it's easy to edit.
const MSG_EMPTY = "Paste a YouTube link to get started.";
const MSG_INVALID = "That doesn't look like a YouTube video link. Try one like https://www.youtube.com/watch?v=...";
const MSG_LOADING = "Analyzing video...";
const MSG_FAILED = "Couldn't analyze this video. Check your connection and try again.";

// ----- page elements, grabbed once -----
const $ = (id) => document.getElementById(id);
const els = {
  form: $("analyze-form"), urlInput: $("video-url"), analyzeBtn: $("analyze-btn"),
  urlError: $("url-error"), status: $("status"),
  layout: $("layout"), resultsMain: $("results-main"), resultsSide: $("results-side"),
  playerEmptyTitle: $("player-empty-title"), playerEmptyDetail: $("player-empty-detail"),
  playerBadge: $("player-badge"),
  timelineTrack: $("timeline-track"), timelineProgress: $("timeline-progress"),
  timelineTicks: $("timeline-ticks"), timelineLegend: $("timeline-legend"),
  momentsList: $("moments-list"),
  verdictHeadline: $("verdict-headline"), verdictDetail: $("verdict-detail"),
  verdictNote: $("verdict-note"), verdictChips: $("verdict-chips"),
  audience: $("audience"), sensitivity: $("sensitivity"), sensitivityTicks: $("sensitivity-ticks"),
  modeGroup: $("mode-group"),
  minuteChart: $("minute-chart"), minuteSummary: $("minute-summary"),
};

// ----- STATE: everything the person can change, plus the loaded data -----
const state = {
  analysis: null,        // the model output (or sample data)
  sensitivity: SENSITIVITY_LEVELS[0].value,
  audience: "Teens",
  mode: "none",          // none | mute | skip
};
let isLoading = false;

// ----- redraw everything that depends on the data or the controls -----
function update() {
  if (!state.analysis) return;
  const { segments, duration } = state.analysis;

  // 1) filter by sensitivity FIRST, then calculate (computeStats does both)
  const stats = computeStats(segments, duration, state.sensitivity);

  // 2) draw
  renderTimeline(
    { track: els.timelineTrack, ticks: els.timelineTicks },
    toTimelineMarkers(stats.segments, duration),   // merged markers
    timelineTicks(duration),
    seekTo,
  );
  renderMoments(els.momentsList, stats.segments, seekTo);
  renderSuitability(
    { headline: els.verdictHeadline, detail: els.verdictDetail, note: els.verdictNote, chips: els.verdictChips },
    describeSuitability(stats, state.audience),
  );
  drawChart(stats);
  updateProgress();
  updatePlayerPlaceholder();
}

function drawChart(stats) {
  // Chart.js comes from the internet; if it didn't load, say so instead of crashing.
  if (typeof Chart === "undefined") {
    els.minuteSummary.textContent = "The chart couldn't load. Check your internet connection.";
    return;
  }
  createMinuteChart(els.minuteChart, stats.minuteBuckets);
  els.minuteSummary.textContent = summarizeMinuteBuckets(stats.minuteBuckets);
}

// The gray fill on the timeline = how far into the video we are.
function updateProgress() {
  const duration = state.analysis?.duration ?? 0;
  const pct = duration > 0 ? Math.min(100, (getCurrentTime() / duration) * 100) : 0;
  els.timelineProgress.style.width = `${pct}%`;
}

// Until the real player exists, the video area just reports what it knows.
function updatePlayerPlaceholder() {
  if (!state.analysis) return;
  const { video_id, duration } = state.analysis;
  els.playerEmptyTitle.textContent = "The video player goes here";
  els.playerEmptyDetail.textContent =
    `Video ${video_id} · ${formatTime(duration)} long · position ${formatTime(getCurrentTime())}`;
}

function updateBadge() {
  const text = PLAYBACK_MODES[state.mode].badge;
  els.playerBadge.textContent = text ?? "";
  els.playerBadge.hidden = !text;
}

// ----- small helpers for the URL form -----
function showError(message) {
  els.urlError.textContent = message;
  els.urlError.hidden = false;
  els.urlInput.setAttribute("aria-invalid", "true");
  els.urlInput.focus();
}
function clearError() {
  els.urlError.hidden = true;
  els.urlError.textContent = "";
  els.urlInput.removeAttribute("aria-invalid");
}
function setStatus(message, kind = "info") {
  els.status.textContent = message;
  els.status.dataset.state = kind;
}
function setLoading(loading) {
  isLoading = loading;
  els.analyzeBtn.setAttribute("aria-disabled", String(loading)); // keeps keyboard focus on the button
  els.analyzeBtn.textContent = loading ? "Analyzing..." : "Analyze";
}

// ----- when a result arrives -----
function showResults(analysis) {
  state.analysis = analysis;
  seekTo(0); // new video, start at the beginning

  els.layout.classList.remove("is-empty");
  els.resultsMain.hidden = false;
  els.resultsSide.hidden = false;

  const stats = computeStats(analysis.segments, analysis.duration, "mild");
  const length = formatTime(analysis.duration);
  const found = stats.totalFlags === 0
    ? `No flags found in this ${length} video.`
    : `Found ${stats.totalFlags} flag${stats.totalFlags === 1 ? "" : "s"} in this ${length} video.`;
  setStatus(found + (analysis.is_dummy ? " This is sample data; the model isn't connected yet." : ""));

  update();
}

async function analyze() {
  if (isLoading) return;                    // ignore double-clicks while a request runs

  const raw = els.urlInput.value.trim();
  const videoId = extractVideoId(raw);
  if (!videoId) {
    showError(raw ? MSG_INVALID : MSG_EMPTY);
    return;
  }

  clearError();
  setStatus(MSG_LOADING);
  setLoading(true);
  try {
    showResults(await loadAnalysis(videoId));
  } catch (err) {
    console.error(err);                     // technical detail goes to the console (F12)
    setStatus(MSG_FAILED, "error");
  } finally {
    setLoading(false);
  }
}

// ----- one-time setup: fill in the controls and attach events -----
renderAudienceOptions(els.audience, AUDIENCES, state.audience);
renderSensitivityTicks(els.sensitivityTicks, SENSITIVITY_LEVELS);
setActiveTick(els.sensitivityTicks, 0);
renderLegend(els.timelineLegend);

els.form.addEventListener("submit", (event) => {
  event.preventDefault();                   // stop the browser reloading the page
  analyze();
});
els.urlInput.addEventListener("input", clearError);

els.sensitivity.addEventListener("input", () => {
  const index = Number(els.sensitivity.value);          // slider gives 0, 1, or 2
  state.sensitivity = SENSITIVITY_LEVELS[index].value;
  els.sensitivity.setAttribute("aria-valuetext", SENSITIVITY_LEVELS[index].label); // screen readers
  setActiveTick(els.sensitivityTicks, index);
  update();
});

els.audience.addEventListener("change", () => {
  state.audience = els.audience.value;
  update();
});

els.modeGroup.addEventListener("change", (event) => {
  state.mode = event.target.value;          // value of the radio button picked
  updateBadge();                            // (the actual muting/skipping comes with the player)
});

onTimeChange(() => {                        // runs whenever seekTo() moves the position
  updateProgress();
  updatePlayerPlaceholder();
});

if (USE_DUMMY_DATA && AUTO_LOAD_SAMPLE) {
  els.urlInput.value = SAMPLE_URL;
  analyze();
}
