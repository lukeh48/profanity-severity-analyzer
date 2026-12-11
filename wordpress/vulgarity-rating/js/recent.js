// recent.js — the "Recent videos" list: what is saved, and how it is filtered.
// The list lives in THIS browser only (localStorage): nothing about it is sent to the server,
// and other visitors never see it. All the logic is pure functions on plain arrays, so it can be tested
// without a browser. Only loadList / saveList touch storage, and they take it as a parameter.
//
// What is saved per video is just the key, the name, the three numbers the rating comes from
// (counts, score, duration) and the date. The RATING itself is worked out again every time it is
// shown (see summary.js rate), so a change to the audience limits updates the whole list.

import { SEVERITY_ORDER } from "./analyzer.js";
import { rate } from "./summary.js";

export const STORAGE_KEY = "vr-recent";
export const MAX_ENTRIES = 50;           // oldest ones fall off the end
const HEX_KEY = /^[0-9a-f]{32}$/;

export function makeEntry(key, filename, summary, now = Date.now()) {
  return { key, filename: String(filename || "Untitled video"), counts: summary.counts, score: summary.score, duration: summary.duration, savedAt: now };
}

export function ratingOf(entry) {
  return rate(entry.counts, entry.score, entry.duration).verdict;
}

// Newest first. Opening the same video again replaces its old line instead of adding a second one.
export function addEntry(list, entry, max = MAX_ENTRIES) {
  return [entry, ...list.filter((e) => e.key !== entry.key)].slice(0, max);
}

export function removeEntry(list, key) {
  return list.filter((e) => e.key !== key);
}

// audience: "All" or an audience name (matches the rating exactly). query: part of the file name, any capitalisation.
export function filterEntries(list, { audience = "All", query = "" } = {}) {
  const q = String(query).trim().toLowerCase();
  return list.filter((e) => (audience === "All" || ratingOf(e) === audience) && (!q || e.filename.toLowerCase().includes(q)));
}

// { All: 7, Kids: 2, Teens: 3, ... } for the filter buttons
export function countByRating(list, audienceNames) {
  const result = { All: list.length };
  for (const name of audienceNames) result[name] = 0;
  for (const e of list) result[ratingOf(e)] += 1;
  return result;
}

// Anything read back from storage is checked: a hand-edited or old value must not break the page.
function cleanEntry(raw) {
  if (!raw || typeof raw !== "object" || !HEX_KEY.test(raw.key)) return null;
  const counts = {};
  for (const s of SEVERITY_ORDER) {
    const n = raw.counts?.[s];
    if (!Number.isInteger(n) || n < 0) return null;
    counts[s] = n;
  }
  if (!Number.isFinite(raw.score) || !(raw.duration > 0) || !Number.isFinite(raw.savedAt)) return null;
  return { key: raw.key, filename: String(raw.filename ?? "Untitled video").slice(0, 300), counts, score: raw.score, duration: raw.duration, savedAt: raw.savedAt };
}

export function parseList(text) {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data.map(cleanEntry).filter(Boolean).slice(0, MAX_ENTRIES) : [];
  } catch { return []; }
}

// Browsers can block storage (private mode, strict settings): even READING window.localStorage may throw,
// so it is looked up inside the try. The page then simply works without a saved list.
export function loadList(storage) {
  try { return parseList((storage ?? globalThis.localStorage).getItem(STORAGE_KEY) ?? "[]"); } catch { return []; }
}

export function saveList(list, storage) {
  try { (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(list)); return true; } catch { return false; }
}
