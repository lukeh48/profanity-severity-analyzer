// app.js — connects everything: the intake box, following the job, showing the rating,
// and the Recent videos list. Calculations live in summary.js / recent.js / donut.js,
// drawing in render.js, and the upload / link import / server calls come from the Analyzer plugin (analyzer.js).

import {
  AUDIENCES, parseJobInput, fetchJob, pollIntervalMs, JobNotFoundError, DEMO_KEY, API_BASE, IMPORT_BASE,
  uploadVideo, checkFile, formatBytes, importFromLink, looksLikeWebLink, describeJob, jobToAnalysis,
} from "./analyzer.js";
import { reportHeightToParent, reportJobToParent } from "../../vulgarity-analyzer/js/embed.js";
import { summarize, rate, durationFor } from "./summary.js";
import { makeEntry, addEntry, removeEntry, filterEntries, countByRating, ratingOf, loadList, saveList } from "./recent.js";
import { renderResult, renderFilter, renderRecentList } from "./render.js";

const MSG_EMPTY = "Paste a video link, or choose a video file.";
const MSG_INVALID = "That doesn't look like a link to a video. Paste a video link (YouTube or another supported site, or a direct link ending in .mp4, .webm, etc.), or upload the file.";
const MSG_NOT_FOUND = "No job found with that key. Check the link and try again.";
const MSG_OFFLINE = "Can't reach the server. Retrying...";

const $ = (id) => document.getElementById(id);
const els = {
  dropzone: $("dropzone"), chooseBtn: $("choose-btn"), cancelBtn: $("cancel-btn"), fileInput: $("file-input"),
  form: $("open-form"), input: $("job-input"), inputError: $("input-error"),
  status: $("status"), progress: $("job-progress"),
  result: $("result"), name: $("result-name"), verdict: $("result-verdict"), sentence: $("result-sentence"),
  fit: $("result-fit"), donutBox: $("donut-box"), legend: $("donut-legend"), meta: $("result-meta"), fullLink: $("full-link"),
  recent: $("recent"), recentHeading: $("recent-heading"), filterRow: $("filter-row"), search: $("search"),
  recentCount: $("recent-count"), recentList: $("recent-list"),
};

// The Analyzer page's address (the server fills this in). Used for the "Open full analysis" links.
let analyzerUrl = "";
try { analyzerUrl = JSON.parse($("vr-config")?.textContent ?? "{}").analyzerUrl ?? ""; } catch { /* no config: no links */ }
const fullLinkFor = (key) => {
  if (!analyzerUrl) return "";
  const url = new URL(analyzerUrl, location.href);
  url.searchParams.set("job", key);
  return url.href;
};

// ----- state -----
const AUDIENCE_NAMES = AUDIENCES.map((a) => a.name);
const state = { list: loadList(), filter: "All", query: "", shownKey: null };
let pollToken = 0;                 // a new job makes older polling loops stop
let controller = null;             // set while an upload / import is running
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setStatus(text, kind = "") { els.status.textContent = text; els.status.dataset.state = kind; }
function showInputError(message) { els.inputError.textContent = message; els.inputError.hidden = false; els.input.setAttribute("aria-invalid", "true"); els.input.focus(); }
function clearInputError() { els.inputError.hidden = true; els.inputError.textContent = ""; els.input.removeAttribute("aria-invalid"); }

// ----- the rating card -----
function showSummary(key, name, summary, { focus = false } = {}) {
  state.shownKey = key;
  renderResult(els, { name, summary, analyzerLink: fullLinkFor(key) });
  renderRecent();
  if (focus) els.name.focus();
}

// ----- the Recent videos list -----
function renderRecent() {
  els.recent.hidden = state.list.length === 0;
  if (state.list.length === 0) return;
  const counts = countByRating(state.list, AUDIENCE_NAMES);
  if (state.filter !== "All" && counts[state.filter] === 0 && !state.query) state.filter = "All";   // the last video of a rating was removed
  renderFilter(els.filterRow, AUDIENCE_NAMES, counts, state.filter, (name) => { state.filter = name; renderRecent(); });
  const shown = filterEntries(state.list, { audience: state.filter, query: state.query });
  els.recentCount.textContent = shown.length === state.list.length
    ? `${state.list.length} ${state.list.length === 1 ? "video" : "videos"}`
    : `Showing ${shown.length} of ${state.list.length} videos`;
  renderRecentList(els.recentList, shown.map((entry) => ({ entry, verdict: ratingOf(entry) })), {
    selectedKey: state.shownKey,
    linkFor: (entry) => fullLinkFor(entry.key),
    onShow: (entry) => showSummary(entry.key, entry.filename, { counts: entry.counts, score: entry.score, duration: entry.duration, total: entryTotal(entry), ...rate(entry.counts, entry.score, entry.duration) }, { focus: true }),
    onRemove: (entry) => {
      state.list = removeEntry(state.list, entry.key);
      saveList(state.list);
      if (state.shownKey === entry.key) state.shownKey = null;
      renderRecent();
      els.recentHeading.focus();
    },
  });
  if (shown.length === 0) els.recentList.replaceChildren(Object.assign(document.createElement("li"), { className: "recent-empty", textContent: "No videos match. Change the rating or the search." }));
}
const entryTotal = (e) => e.counts.mild + e.counts.strong + e.counts.severe;

els.search.addEventListener("input", () => { state.query = els.search.value; renderRecent(); });

// ----- following a job until the rating is ready -----
async function followJob(key) {
  const token = ++pollToken;
  els.result.hidden = true;
  state.shownKey = null;
  renderRecent();
  const url = new URL(location.href); url.searchParams.set("job", key); history.replaceState(null, "", url);
  reportJobToParent(key);
  setStatus("Checking job...");
  els.progress.hidden = true;

  while (token === pollToken) {
    let job;
    try { job = await fetchJob(key); }
    catch (err) {
      if (token !== pollToken) return;
      if (err instanceof JobNotFoundError) { setStatus(MSG_NOT_FOUND, "error"); return; }
      console.error(err); setStatus(MSG_OFFLINE, "error"); await sleep(5000); continue;
    }
    if (token !== pollToken) return;

    const info = describeJob(job);
    if (info.resultsReady) {                       // "done": the flagged words are final (the censored copy doesn't matter here)
      els.progress.hidden = true;
      try {
        const rawSegments = Array.isArray(job.result?.segments) ? job.result.segments : [];
        const duration = durationFor(job, rawSegments.map((s) => ({ end_time: s.end })));
        const analysis = jobToAnalysis(job, { playerDuration: duration });
        const summary = summarize(analysis.segments, analysis.duration);
        const name = job.filename || "Untitled video";
        state.list = addEntry(state.list, makeEntry(key, name, summary));
        saveList(state.list);
        showSummary(key, name, summary);
        setStatus(`Rating ready: ${summary.verdict}.`);
      } catch (err) { console.error(err); setStatus(`Couldn't read the results. ${err.message}`, "error"); }
      return;
    }
    els.progress.hidden = info.progress === null;
    if (info.progress !== null) els.progress.value = info.progress;
    els.progress.setAttribute("aria-label", info.label);
    setStatus([info.label, info.detail].filter(Boolean).join(" "), info.isError ? "error" : "");
    if (info.isFinal) return;                      // failed
    await sleep(pollIntervalMs(key));
  }
}

// ----- the intake box (a file or a link) -----
function setBusy(on) {
  els.chooseBtn.disabled = on;
  els.cancelBtn.hidden = !on;
  els.dropzone.classList.toggle("is-busy", on);
}

async function runIntake(verb, label, run) {
  if (controller) return;
  const token = ++pollToken;
  els.result.hidden = true;
  clearInputError();
  controller = new AbortController();
  setBusy(true);
  setStatus(`${verb} ${label}...`);
  els.progress.hidden = false; els.progress.value = 0; els.progress.setAttribute("aria-label", `${verb} progress`);
  try {
    const key = await run({
      signal: controller.signal,
      onProgress: ({ sent, total, filename, phase, percent }) => {
        if (phase === "fetching") { els.progress.value = (percent ?? 0) / 100; setStatus(`Downloading the video from the link: ${Math.floor(percent ?? 0)}%`); return; }
        els.progress.value = total ? sent / total : 0;
        setStatus(`${verb} ${filename || label}: ${Math.floor((sent / total) * 100)}% (${formatBytes(sent)} of ${formatBytes(total)})`);
      },
    });
    if (token !== pollToken) return;
    followJob(key);
  } catch (err) {
    els.progress.hidden = true;
    if (err.name === "AbortError") setStatus("Canceled.");
    else { console.error(err); setStatus(`${verb} failed. ${err.message}`, "error"); }
  } finally { controller = null; setBusy(false); }
}

function startUpload(file) {
  const check = checkFile(file);
  if (!check.ok) { clearInputError(); setStatus(check.error, "error"); return; }
  runIntake("Uploading", file.name, (opts) => uploadVideo(file, { apiBase: API_BASE, ...opts }));
}
const startLinkImport = (url) => runIntake("Importing", "video from link", (opts) => importFromLink(url, { apiBase: IMPORT_BASE, ...opts }));

els.chooseBtn.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", () => { const file = els.fileInput.files[0]; els.fileInput.value = ""; if (file) startUpload(file); });
els.cancelBtn.addEventListener("click", () => controller?.abort());

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
els.dropzone.addEventListener("dragover", (e) => { e.preventDefault(); els.dropzone.classList.add("is-dragover"); });
els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("is-dragover"));
els.dropzone.addEventListener("drop", (e) => { e.preventDefault(); els.dropzone.classList.remove("is-dragover"); const f = e.dataTransfer?.files?.[0]; if (f) startUpload(f); });

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = els.input.value.trim();
  if (!raw) { showInputError(MSG_EMPTY); return; }
  const key = parseJobInput(raw);                   // a job link or key from the Video Rater / Analyzer still works
  if (key && key !== DEMO_KEY) { clearInputError(); els.input.value = ""; followJob(key); return; }
  if (looksLikeWebLink(raw)) { els.input.value = ""; startLinkImport(raw); return; }
  showInputError(MSG_INVALID);
});
els.input.addEventListener("input", clearInputError);

// ----- start up -----
reportHeightToParent();
renderRecent();
const fromAddress = parseJobInput(new URLSearchParams(location.search).get("job") ?? "");
if (fromAddress && fromAddress !== DEMO_KEY) followJob(fromAddress);
else setStatus("Paste a link or choose a file to get its audience rating.");
