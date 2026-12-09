// jobApi.js — talks to the server about jobs (and provides a fake "demo" job).
// Replaces the old api.js. Only READS jobs; it never sends the worker token.

// "" means "the same website this page is on", which is right once the page is hosted
// on the server. When developing on your own computer (Live Server), set this to
// "http://100.104.49.87" (the server must then allow cross-origin requests), or just
// use the demo job, which needs no server.
export const SERVER_ORIGIN = "";
export const API_BASE = `${SERVER_ORIGIN}/wp-json/rater/v1`;
export const IMPORT_BASE = `${SERVER_ORIGIN}/wp-json/vulgarity/v1`;   // our plugin's link-import endpoints

export const DEMO_KEY = "demo";

export class JobNotFoundError extends Error {}

const HEX_KEY = /^[0-9a-f]{32}$/i;

// Accepts: a 32-character key, the word "demo", or any link that contains a key, like
//   http://100.104.49.87/video-rater/?job=KEY
//   http://100.104.49.87/wp-content/uploads/video-rater/KEY/input.mp4
// Returns the key (lowercase) or null.
export function parseJobInput(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!text) return null;
  if (text.toLowerCase() === DEMO_KEY) return DEMO_KEY;
  if (HEX_KEY.test(text)) return text.toLowerCase();

  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "http://" + text);
  } catch {
    return null;
  }
  const fromQuery = url.searchParams.get("job");
  if (fromQuery) {
    if (HEX_KEY.test(fromQuery)) return fromQuery.toLowerCase();
    if (fromQuery.toLowerCase() === DEMO_KEY) return DEMO_KEY;
  }
  const inPath = url.pathname.match(/\/([0-9a-f]{32})(?:\/|$)/i);
  return inPath ? inPath[1].toLowerCase() : null;
}

// How often to ask the server for an update (the demo moves faster).
export function pollIntervalMs(key) {
  return key === DEMO_KEY ? 1000 : 3000;
}

export async function fetchJob(key, { signal } = {}) {
  if (key === DEMO_KEY) {
    // The demo video sits next to the js folder, wherever this page is being shown from.
    return demoJobAt((Date.now() - demoStartedAt) / 1000, new URL("../", import.meta.url).href);
  }
  const response = await fetch(`${API_BASE}/jobs/${encodeURIComponent(key)}`, {
    signal, headers: { Accept: "application/json" },
  });
  if (response.status === 404) throw new JobNotFoundError(`No job with key ${key}.`);
  if (!response.ok) throw new Error(`Server returned ${response.status}.`);
  return response.json();
}

// ---------- the demo job ----------
// A pretend job that moves through the real statuses in about 8 seconds, so you can
// see every screen without a worker. Its video is data/demo/demo.webm (40 s).
// Segments are in the SERVER's format (start / end / word), like a real worker sends.
let demoStartedAt = Date.now();
export function resetDemo() { demoStartedAt = Date.now(); }

const DEMO_SEGMENTS = [
  { start: 6.0,  end: 6.6,  word: "damn",       text: "damn, that was close",            severity: "mild",   confidence: 0.78, context: "exclamation" },
  { start: 14.2, end: 14.8, word: "f***ing",    text: "this f***ing thing never works",  severity: "strong", confidence: 0.94, context: "directed at an object" },
  { start: 15.5, end: 16.0, word: "damn",       text: "damn it",                         severity: "mild",   confidence: 0.70 },
  { start: 27.0, end: 27.8, word: "[redacted]", text: "you [redacted], get out of the way", severity: "severe", confidence: 0.97, context: "directed at a person" },
  { start: 36.4, end: 37.0, word: "bulls***",   text: "this is complete bulls***",       severity: "strong", confidence: 0.85, context: "expressing frustration" },
];

// What the server would return `elapsedSeconds` after the job was created.
// (Deliberately has NO duration, like the real worker might, so the page has to
// get it from the video player.)
export function demoJobAt(elapsedSeconds, baseUrl) {
  const base = {
    key: DEMO_KEY, filename: "demo.webm", size: 0, received: 0,
    stage: null, censoring: false, files: [], result: {},
    original: { url: new URL("data/demo/demo.webm", baseUrl).href, type: "video/webm" },
  };
  const t = elapsedSeconds;
  if (t < 2) return { ...base, status: "queued", queue_position: 1, worker_seen: 3 };
  if (t < 4) return { ...base, status: "queued", stage: "extracting", queue_position: null, worker_seen: 3 };
  if (t < 8) {
    return { ...base, status: "processing", queue_position: null, worker_seen: 1,
             result: { progress: (t - 4) / 4, message: "Transcribing" } };
  }
  return { ...base, status: "done", queue_position: null, worker_seen: 1,
           result: { rating: "R", segments: DEMO_SEGMENTS } };
}
