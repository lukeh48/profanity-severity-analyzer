// Run with `node test/censor_check.mjs`
import assert from "node:assert/strict";
import { maskWord, flaggedWords, censorText, displayText } from "../js/censor.js";
import { toTimelineMarkers } from "../js/timeline.js";

// masking keeps the first letter and the length
assert.equal(maskWord("fucking"), "f******");
assert.equal(maskWord("Nigga"), "N****");
assert.equal(maskWord("ho"), "**");
assert.equal(maskWord("[redacted]"), "[redacted]");

// flagged words: lower case, no duplicates, longest first
const segs = [
  { word: "Fuck", text: "a" }, { word: "fucking", text: "b" }, { word: "fuck", text: "c" }, { text: "no word" },
];
assert.deepEqual(flaggedWords(segs), ["fucking", "fuck"]);

// whole words only, any capitalisation, punctuation around the word is kept
const words = flaggedWords(segs);
assert.equal(censorText("Man, Fuck you. I'll see you", words), "Man, F*** you. I'll see you");
assert.equal(censorText("she ever stop fucking, with that", words), "she ever stop f******, with that");
assert.equal(censorText("fuck fuck", words), "f*** f***");
assert.equal(censorText("a fuckup and a motherfuck", words), "a fuckup and a motherfuck");   // part of a longer word: left alone
assert.equal(censorText("already f***ing masked", words), "already f***ing masked");
assert.equal(censorText("clean sentence", words), "clean sentence");
assert.equal(censorText("anything", []), "anything");

// words with special characters can't break the pattern
assert.equal(censorText("you [redacted], get out", ["[redacted]"]), "you [redacted], get out");   // an existing placeholder stays as it is
assert.equal(censorText("a (b) c", ["(b)"]), "a (** c");                                         // no crash on regex characters

// the display rule: off = unchanged; on = masked; on but no word known = hide the phrase
const seg = { word: "fuck", text: "oh fuck that" };
assert.equal(displayText(seg, false, ["fuck"]), "oh fuck that");
assert.equal(displayText(seg, true, ["fuck"]), "oh f*** that");
assert.equal(displayText({ text: "mystery phrase" }, true, ["fuck"]), "[phrase hidden]");
assert.equal(displayText({ text: "mystery phrase" }, false, []), "mystery phrase");

// the timeline hover text follows the same rule
const markers = toTimelineMarkers(
  [{ start_time: 5, end_time: 6, text: "oh fuck that", severity: "strong", word: "fuck" }],
  60, undefined, (s) => displayText(s, true, ["fuck"]));
assert.ok(markers[0].tooltip.includes("oh f*** that") && !markers[0].tooltip.includes("fuck"));
const unchanged = toTimelineMarkers([{ start_time: 5, end_time: 6, text: "oh fuck that", severity: "strong" }], 60);
assert.ok(unchanged[0].tooltip.includes("oh fuck that"));      // old calls still work

console.log("Censor checks passed ✅");
