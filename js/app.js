// app.js — connects everything. It keeps the page's STATE (what the person has chosen),
// polls the server about the job, plays the video, and redraws when anything changes.
// The calculations live in stats.js / timeline.js / suitability.js / muteSkip.js, the
// drawing helpers in render.js and charts.js; this file calls them in the right order.

import { parseJobInput, fetchJob, resetDemo, pollIntervalMs, JobNotFoundError, DEMO_KEY, SERVER_ORIGIN, API_BASE, IMPORT_BASE } from "./jobApi.js";
import { uploadVideo, checkFile, formatBytes } from "./upload.js";
import { importFromLink, looksLikeWebLink } from "./linkImport.js";
import { reportHeightToParent, reportJobToParent } from "./embed.js";
import { describeJob, jobToAnalysis } from "./jobAdapter.js";
import { computeStats } from "./stats.js";
import { toTimelineMarkers, timelineTicks, formatTime } from "./timeline.js";
import { describeSuitability } from "./suitability.js";
import { flaggedWords, displayText } from "./censor.js";
import { createMinuteChart, summarizeMinuteBuckets } from "./charts.js";
import { createVideoPlayer } from "./player.js";
import { seekTo, setTime, getCurrentTime, onTimeChange, attachPlayer } from "./playback.js";
import { buildWindows, decideAction } from "./muteSkip.js";
import { SENSITIVITY_LEVELS, AUDIENCES, PLAYBACK_MODES } from "./constants.js";
import {
  renderAudienceOptions, renderSensitivityTicks, setActiveTick, renderLegend,
  renderTimeline, renderMoments, renderSuitability,
} from "./render.js";

// Wording lives in one place so it's easy to edit.
const MSG_EMPTY = "Paste a job link or key, or upload a video file above.";
const MSG_INVALID = "That doesn't look like a job key or a link to a video file. A job link contains a 32-character code. A video link is a YouTube link, a link from a supported site, or a direct file link ending in .mp4, .webm, etc. For other sites, download the video and upload the file.";
const MSG_NOT_FOUND = "No job found with that key. Check the link and try again.";
const MSG_UPLOAD_CANCELED = "Upload canceled.";
const MSG_OFFLINE = "Can't reach the server. Retrying...";
const MSG_NO_PLAY = "This browser can't play this video file";
const MSG_NO_PLAY_DETAIL = "The analysis still works. Try another browser, or upload an MP4.";

// ----- page elements, grabbed once -----
const $ = (id) => document.getElementById(id);
const els = {
  dropzone: $("dropzone"), chooseBtn: $("choose-btn"), cancelBtn: $("cancel-btn"), fileInput: $("file-input"),
  form: $("open-form"), input: $("job-input"), inputError: $("input-error"), uploadLink: $("upload-link"),
  status: $("status"), progress: $("job-progress"),
  layout: $("layout"), resultsMain: $("results-main"), resultsSide: $("results-side"),
  video: $("video"), playerEmpty: $("player-empty"),
  playerEmptyTitle: $("player-empty-title"), playerEmptyDetail: $("player-empty-detail"),
  playerBadge: $("player-badge"),
  timelineTrack: $("timeline-track"), timelineProgress: $("timeline-progress"),
  timelineTicks: $("timeline-ticks"), timelineLegend: $("timeline-legend"),
  momentsList: $("moments-list"),
  verdictHeadline: $("verdict-headline"), verdictDetail: $("verdict-detail"),
  verdictNote: $("verdict-note"), verdictChips: $("verdict-chips"),
  audience: $("audience"), sensitivity: $("sensitivity"), sensitivityTicks: $("sensitivity-ticks"),
  censor: $("censor"),
  modeGroup: $("mode-group"),
  minuteChart: $("minute-chart"), minuteSummary: $("minute-summary"),
};

// ----- STATE: everything the person can change, plus the loaded results -----
const state = {
  analysis: null,                 // the converted results (null until the job is done)
  windows: [],                    // time windows to mute/skip (from the filtered flags)
  sensitivity: SENSITIVITY_LEVELS[0].value,
  audience: "Teens",
  mode: "none",                   // none | mute | skip
  censor: loadCensorChoice(),     // true = hide the flagged words in the moments list and timeline tooltips
};

// The choice is remembered in this browser. Storage can be blocked (private mode, embedded pages),
// so every use is wrapped: if it fails, we just use the default (censored) and carry on.
function loadCensorChoice() {
  try { return localStorage.getItem("va-censor") !== "off"; } catch { return true; }
}
function saveCensorChoice(on) {
  try { localStorage.setItem("va-censor", on ? "on" : "off"); } catch { /* not remembered: fine */ }
}
let pollToken = 0;                // bumped each time a job is opened, to stop an old poll loop
let resultsNote = null;           // the sentence shown once results are ready (or why they failed)
let resultsNoteKind = "info";
let weMuted = false;              // true only while WE have muted the video (not the viewer)

// ----- the video player -----
const player = createVideoPlayer(els.video);
attachPlayer(player);
player.onTime((t) => { setTime(t); applyMuteSkip(t); });     // runs ~10 times a second while playing
player.onReady(() => setOverlay(null));                       // video loaded: hide the overlay
player.onError(() => setOverlay(MSG_NO_PLAY, MSG_NO_PLAY_DETAIL));

function setOverlay(title, detail = "") {
  els.playerEmpty.hidden = title === null;
  if (title !== null) {
    els.playerEmptyTitle.textContent = title;
    els.playerEmptyDetail.textContent = detail;
  }
}

// ----- mute / skip -----
function applyMuteSkip(t) {
  const action = decideAction(state.mode, state.windows, t);
  if (action.skipTo !== null) {
    player.seekTo(action.skipTo);
    return;
  }
  if (action.mute) {
    // Mute only if the viewer hasn't muted already, and remember that WE did it,
    // so we only ever undo our own muting.
    if (!player.isMuted()) { player.setMuted(true); weMuted = true; }
  } else if (weMuted) {
    player.setMuted(false);
    weMuted = false;
  }
}

function updateBadge() {
  const text = PLAYBACK_MODES[state.mode].badge;
  els.playerBadge.textContent = text ?? "";
  els.playerBadge.hidden = !text;
}

// ----- redraw everything that depends on the data or the controls -----
function update() {
  if (!state.analysis) return;
  const { segments, duration } = state.analysis;

  // 1) filter by sensitivity FIRST, then calculate (computeStats does both)
  const stats = computeStats(segments, duration, state.sensitivity);
  state.windows = buildWindows(stats.segments);             // what to mute/skip follows the slider too

  // 2) draw
  // Words to hide come from ALL flagged segments (not just the ones the slider shows), because a hidden
  // mild word can still sit inside the phrase of a strong one.
  const words = flaggedWords(segments);
  const textFor = (seg) => displayText(seg, state.censor, words);

  renderTimeline(
    { track: els.timelineTrack, ticks: els.timelineTicks },
    toTimelineMarkers(stats.segments, duration, undefined, textFor),
    timelineTicks(duration),
    seekTo,
  );
  renderMoments(els.momentsList, stats.segments, seekTo, textFor);
  renderSuitability(
    { headline: els.verdictHeadline, detail: els.verdictDetail, note: els.verdictNote, chips: els.verdictChips },
    describeSuitability(stats, state.audience),
  );
  drawChart(stats);
  updateProgress();
  applyMuteSkip(getCurrentTime());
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

// ----- the status line and progress bar -----
function setStatus(text, kind = "info") {
  if (els.status.textContent !== text) els.status.textContent = text;   // don't re-announce identical text
  els.status.dataset.state = kind;
}

function withPeriod(text) { return /[.!?]$/.test(text) ? text : `${text}.`; }

function renderJobStatus(info) {
  if (resultsNote) {
    // Results are on screen: keep the summary, and mention the bleeped copy if it's still being made.
    setStatus(resultsNote + (info.phase === "censoring" ? " Making the censored video..." : ""), resultsNoteKind);
    els.progress.hidden = true;
    return;
  }
  setStatus([withPeriod(info.label), info.detail].filter(Boolean).join(" "), info.isError ? "error" : "info");
  els.progress.hidden = info.progress === null;
  els.progress.value = info.progress ?? 0;
}

// ----- when the job is done: convert and draw -----
async function showResultsFor(job, token) {
  try {
    // If the worker didn't send the video's length, the video player knows it.
    let playerDuration;
    if (!Number.isFinite(job.result?.duration)) {
      playerDuration = (await player.whenReady().catch(() => null)) ?? undefined;
    }
    if (token !== pollToken) return;

    const analysis = jobToAnalysis(job, { playerDuration });
    state.analysis = analysis;

    const total = computeStats(analysis.segments, analysis.duration, "mild").totalFlags;
    const length = formatTime(analysis.duration);
    resultsNote = total === 0
      ? `Analysis complete. No flags found in this ${length} video.`
      : `Analysis complete. Found ${total} flag${total === 1 ? "" : "s"} in this ${length} video.`;
    resultsNoteKind = "info";

    els.layout.classList.remove("is-empty");
    els.resultsMain.hidden = false;
    els.resultsSide.hidden = false;
    update();
  } catch (err) {
    console.error(err);
    resultsNote = `The analysis finished, but the results couldn't be read: ${err.message}`;
    resultsNoteKind = "error";
  }
}

// ----- opening a job and following it until it's done -----
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function resetResults() {
  state.analysis = null;
  state.windows = [];
  resultsNote = null;
  els.layout.classList.add("is-empty");
  els.resultsMain.hidden = true;
  els.resultsSide.hidden = true;
  els.progress.hidden = true;
  if (weMuted) { player.setMuted(false); weMuted = false; }
  player.unload();
  setOverlay("Waiting for the video...", "");
}

async function openJob(key) {
  const token = ++pollToken;               // any older loop sees a new token and stops
  resetResults();
  if (key === DEMO_KEY) resetDemo();

  // Put the key in the address bar, so the link can be saved or shared.
  const url = new URL(location.href);
  url.searchParams.set("job", key);
  history.replaceState(null, "", url);
  reportJobToParent(key);                  // if we're inside another page, let it update its address too
  els.input.value = "";
  setStatus("Checking job...");

  let videoLoaded = false;
  let resultsHandled = false;

  while (token === pollToken) {
    let job;
    try {
      job = await fetchJob(key);
    } catch (err) {
      if (token !== pollToken) return;
      if (err instanceof JobNotFoundError) { setStatus(MSG_NOT_FOUND, "error"); setOverlay("No video", ""); return; }
      console.error(err);
      setStatus(MSG_OFFLINE, "error");     // a network blip: keep trying
      await sleep(5000);
      continue;
    }
    if (token !== pollToken) return;

    // The video is playable as soon as the upload is done, even while the analysis is still waiting.
    if (!videoLoaded && job.original?.url) {
      player.load(job.original.url);
      videoLoaded = true;
    }

    const info = describeJob(job);
    if (info.resultsReady && !resultsHandled) {
      resultsHandled = true;
      await showResultsFor(job, token);
      if (token !== pollToken) return;
    }
    renderJobStatus(info);

    if (info.isFinal) return;
    await sleep(pollIntervalMs(key));
  }
}

// ----- one-time setup: fill in the controls and attach events -----
renderAudienceOptions(els.audience, AUDIENCES, state.audience);
renderSensitivityTicks(els.sensitivityTicks, SENSITIVITY_LEVELS);
setActiveTick(els.sensitivityTicks, 0);
renderLegend(els.timelineLegend);
els.uploadLink.href = `${SERVER_ORIGIN}/video-rater/`;

function showInputError(message) {
  els.inputError.textContent = message;
  els.inputError.hidden = false;
  els.input.setAttribute("aria-invalid", "true");
  els.input.focus();
}
function clearInputError() {
  els.inputError.hidden = true;
  els.inputError.textContent = "";
  els.input.removeAttribute("aria-invalid");
}

// ----- uploading a video file -----
let uploadController = null;      // set while an upload is running

function setUploading(on) {
  els.chooseBtn.disabled = on;
  els.cancelBtn.hidden = !on;
  els.cancelBtn.textContent = "Cancel";
  els.dropzone.classList.toggle("is-busy", on);
}

// Both ways in (a file, or a link) share this: show progress, then hand the job key to openJob.
// `label` is what we call the video in the status line; `run(options)` does the transfer.
async function runIntake(verb, label, run) {
  if (uploadController) return;                         // one at a time
  const token = ++pollToken;                            // stop following any earlier job
  resetResults();
  clearInputError();
  uploadController = new AbortController();
  setUploading(true);
  setStatus(`${verb} ${label}...`);
  els.progress.hidden = false;
  els.progress.value = 0;
  els.progress.setAttribute("aria-label", `${verb} progress`);

  try {
    const key = await run({
      signal: uploadController.signal,
      onProgress: ({ sent, total, filename, phase, percent }) => {
        if (phase === "fetching") {                     // the server is still downloading the video from YouTube
          els.progress.value = (percent ?? 0) / 100;
          setStatus(`Downloading the video from the link: ${Math.floor(percent ?? 0)}%`);
          return;
        }
        els.progress.value = total ? sent / total : 0;
        const name = filename || label;
        setStatus(`${verb} ${name}: ${Math.floor((sent / total) * 100)}% (${formatBytes(sent)} of ${formatBytes(total)})`);
      },
    });
    if (token !== pollToken) return;
    openJob(key);                                       // from here it's the normal job flow
  } catch (err) {
    els.progress.hidden = true;
    if (err.name === "AbortError") setStatus(MSG_UPLOAD_CANCELED);
    else { console.error(err); setStatus(`${verb} failed. ${err.message}`, "error"); }
    setOverlay("Your video will appear here", "Choose a video file or paste a link above.");
  } finally {
    uploadController = null;
    setUploading(false);
    els.progress.setAttribute("aria-label", "Analysis progress");
  }
}

function startUpload(file) {
  const check = checkFile(file);
  if (!check.ok) { clearInputError(); setStatus(check.error, "error"); return; }
  runIntake("Uploading", file.name, (opts) => uploadVideo(file, { apiBase: API_BASE, ...opts }));
}

function startLinkImport(url) {
  runIntake("Importing", "video from link", (opts) => importFromLink(url, { apiBase: IMPORT_BASE, ...opts }));
}

els.chooseBtn.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", () => {
  const file = els.fileInput.files[0];
  els.fileInput.value = "";                             // so choosing the same file again still fires
  if (file) startUpload(file);
});
els.cancelBtn.addEventListener("click", () => uploadController?.abort());

// Drag and drop. The window-level handlers stop the browser from navigating away to the
// video if it is dropped outside the box.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
els.dropzone.addEventListener("dragover", (e) => { e.preventDefault(); els.dropzone.classList.add("is-dragover"); });
els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("is-dragover"));
els.dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropzone.classList.remove("is-dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) startUpload(file);
});

els.form.addEventListener("submit", (event) => {
  event.preventDefault();                       // stop the browser reloading the page
  const raw = els.input.value.trim();
  if (!raw) { showInputError(MSG_EMPTY); return; }
  const key = parseJobInput(raw);
  if (key) { clearInputError(); openJob(key); return; }
  if (looksLikeWebLink(raw)) { els.input.value = ""; startLinkImport(raw); return; }
  showInputError(MSG_INVALID);
});
els.input.addEventListener("input", clearInputError);

els.sensitivity.addEventListener("input", () => {
  const index = Number(els.sensitivity.value);            // slider gives 0, 1, or 2
  state.sensitivity = SENSITIVITY_LEVELS[index].value;
  els.sensitivity.setAttribute("aria-valuetext", SENSITIVITY_LEVELS[index].label);
  setActiveTick(els.sensitivityTicks, index);
  update();
});

els.censor.checked = state.censor;                        // show the remembered choice
els.censor.addEventListener("change", () => {
  state.censor = els.censor.checked;
  saveCensorChoice(state.censor);
  update();
});

els.audience.addEventListener("change", () => {
  state.audience = els.audience.value;
  update();
});

els.modeGroup.addEventListener("change", (event) => {
  state.mode = event.target.value;                        // value of the radio button picked
  updateBadge();
  applyMuteSkip(getCurrentTime());                        // take effect right away
});

onTimeChange(updateProgress);                              // timeline fill follows the video

reportHeightToParent();

// Opened with ?job=... in the address (a saved or shared link)? Start right away.
const jobFromAddress = parseJobInput(new URLSearchParams(location.search).get("job") ?? "");
if (jobFromAddress) openJob(jobFromAddress);
else setStatus("Upload a video, or open a job, to see its results.");
