// validate.js — checks that the model's output matches the agreed JSON format.
// If a teammate's output is slightly off, we want ONE clear error message
// here, not a confusing crash somewhere inside the charts.

import { SEVERITY_ORDER } from "./constants.js";

// Returns the data if it's fine; throws an Error describing the first problem if not.
export function validateAnalysis(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Analysis data must be an object.");
  }
  if (typeof data.video_id !== "string" || !data.video_id) {
    throw new Error("Analysis data needs a video_id (text).");
  }
  if (typeof data.duration !== "number" || !(data.duration > 0)) {
    throw new Error("Analysis data needs a duration in seconds (a number above 0).");
  }
  if (!Array.isArray(data.segments)) {
    throw new Error("Analysis data needs a segments list.");
  }

  data.segments.forEach((seg, i) => {
    const where = `segments[${i}]`;
    if (!Number.isFinite(seg.start_time) || seg.start_time < 0) {
      throw new Error(`${where}.start_time must be a number of seconds, 0 or more.`);
    }
    if (!Number.isFinite(seg.end_time) || seg.end_time < seg.start_time) {
      throw new Error(`${where}.end_time must be a number that is not before start_time.`);
    }
    if (typeof seg.text !== "string") {
      throw new Error(`${where}.text must be text.`);
    }
    if (!SEVERITY_ORDER.includes(seg.severity)) {
      throw new Error(`${where}.severity must be one of: ${SEVERITY_ORDER.join(", ")}.`);
    }
    // word is optional: the flagged word itself (used by the "Censor flagged words" switch)
    if (seg.word !== undefined && typeof seg.word !== "string") {
      throw new Error(`${where}.word must be text (or left out).`);
    }
    // context is optional (a short note like "directed at a person")
    if (seg.context !== undefined && typeof seg.context !== "string") {
      throw new Error(`${where}.context must be text (or left out).`);
    }
    // confidence is optional, but if it's there it must be a probability
    if (seg.confidence !== undefined && !(seg.confidence >= 0 && seg.confidence <= 1)) {
      throw new Error(`${where}.confidence must be between 0 and 1 (or left out).`);
    }
  });

  return data;
}
