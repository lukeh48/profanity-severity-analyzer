// app.js — connects the page to the data modules. This is the only file here
// that touches the page (the "DOM"). The logic lives in the other modules.

import { extractVideoId } from "./videoUrl.js";
import { loadAnalysis } from "./api.js";
import { computeStats } from "./stats.js";
import { formatTime } from "./timeline.js";

// Grab the page elements once, up front.
const form = document.getElementById("analyze-form");
const urlInput = document.getElementById("video-url");
const analyzeBtn = document.getElementById("analyze-btn");
const urlError = document.getElementById("url-error");
const statusLine = document.getElementById("status");
const playerEmptyDetail = document.getElementById("player-empty-detail");

// Wording lives in one place so it's easy to edit.
const MSG_EMPTY = "Paste a YouTube link to get started.";
const MSG_INVALID = "That doesn't look like a YouTube video link. Try one like https://www.youtube.com/watch?v=...";
const MSG_LOADING = "Analyzing video...";
const MSG_FAILED = "Couldn't analyze this video. Check your connection and try again.";

let isLoading = false;
let currentAnalysis = null; // the latest result; the timeline, charts, and list will read this

// ----- small helpers that change what the page shows -----
function showError(message) {
  urlError.textContent = message;
  urlError.hidden = false;
  urlInput.setAttribute("aria-invalid", "true");
  urlInput.focus(); // put the cursor back so the person can fix it
}

function clearError() {
  urlError.hidden = true;
  urlError.textContent = "";
  urlInput.removeAttribute("aria-invalid");
}

function setStatus(message, state = "info") {
  statusLine.textContent = message;
  statusLine.dataset.state = state; // CSS uses this to color errors
}

function setLoading(loading) {
  isLoading = loading;
  // aria-disabled (instead of disabled) keeps keyboard focus on the button.
  analyzeBtn.setAttribute("aria-disabled", String(loading));
  analyzeBtn.textContent = loading ? "Analyzing..." : "Analyze video";
}

// ----- what happens when a result arrives -----
function showResults(analysis) {
  const stats = computeStats(analysis.segments, analysis.duration, "mild");
  const length = formatTime(analysis.duration);
  const found = stats.totalFlags === 0
    ? `No flags found in this ${length} video.`
    : `Found ${stats.totalFlags} flag${stats.totalFlags === 1 ? "" : "s"} in this ${length} video.`;
  const note = analysis.is_dummy ? " This is sample data; the model isn't connected yet." : "";
  setStatus(found + note);

  // Temporary proof that the URL was understood. The player replaces this next step.
  playerEmptyDetail.textContent = `Video ID: ${analysis.video_id}. The player is added in the next step.`;
}

// ----- events -----
form.addEventListener("submit", async (event) => {
  event.preventDefault();      // stop the browser from reloading the page
  if (isLoading) return;       // ignore double-clicks while a request is running

  const raw = urlInput.value.trim();
  const videoId = extractVideoId(raw);
  if (!videoId) {
    showError(raw ? MSG_INVALID : MSG_EMPTY);
    return;
  }

  clearError();
  setStatus(MSG_LOADING);
  setLoading(true);
  try {
    currentAnalysis = await loadAnalysis(videoId);
    showResults(currentAnalysis);
  } catch (err) {
    console.error(err);        // the technical detail goes to the console (F12)
    setStatus(MSG_FAILED, "error");
  } finally {
    setLoading(false);
  }
});

// Clear the error as soon as the person starts correcting the link.
urlInput.addEventListener("input", clearError);
