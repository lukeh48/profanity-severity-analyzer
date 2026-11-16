// api.js — the ONE place the page gets analysis data from.
// Everything else calls loadAnalysis(videoId) and doesn't care where data comes from.
// When Flask is ready, only this file changes.

import { validateAnalysis } from "./validate.js";

// true  = read data/sample_analysis.json (works with no backend)
// false = ask the Flask server
export const USE_DUMMY_DATA = true;

// Fake waiting time so you can see and test the "Analyzing..." state.
// Set to 0 if it gets annoying.
const MOCK_DELAY_MS = 600;

export async function loadAnalysis(videoId) {
  const data = USE_DUMMY_DATA
    ? await loadDummyAnalysis(videoId)
    : await loadFromServer(videoId);
  return validateAnalysis(data); // fail early if the format is wrong
}

async function loadDummyAnalysis(videoId) {
  await new Promise((resolve) => setTimeout(resolve, MOCK_DELAY_MS));
  const response = await fetch("./data/sample_analysis.json");
  if (!response.ok) throw new Error(`Could not load sample data (${response.status}).`);
  const data = await response.json();
  // Pretend the sample belongs to the video the user asked for, and mark it as fake
  // so the page can say so. (is_dummy is a front-end-only flag, not part of the model format.)
  return { ...data, video_id: videoId, is_dummy: true };
}

async function loadFromServer(videoId) {
  // PLACEHOLDER route: agree on the real URL and response with your backend teammate.
  const response = await fetch(`/api/analyze?video_id=${encodeURIComponent(videoId)}`);
  if (!response.ok) throw new Error(`Server returned ${response.status}.`);
  return response.json();
}
