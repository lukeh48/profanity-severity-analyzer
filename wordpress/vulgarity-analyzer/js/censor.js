// censor.js — hides the swear words the analyzer flagged, in text shown on the page.
// Pure functions (no page code), so they are easy to test.
//
// The worker sends each flagged segment with:
//   word : the flagged word itself, e.g. "fucking"
//   text : the phrase around it, e.g. "if she ever stop fucking with that brain surgeon"
// Censoring a phrase means masking every flagged word in it: "if she ever stop f****** with that ..."
// Only words the analyzer flagged are masked. A swear word it missed would still show.

/** "fucking" -> "f******", "Nigga" -> "N****". Very short words are fully hidden: "ho" -> "**". */
export function maskWord(word) {
  const text = String(word);
  if (/^\[.*\]$/.test(text)) return text;          // already a placeholder like "[redacted]": leave it
  if (text.length <= 2) return "*".repeat(text.length);
  return text[0] + "*".repeat(text.length - 1);
}

/** Every distinct flagged word in a list of segments (lower case, longest first so "fucking" beats "fuck"). */
export function flaggedWords(segments) {
  const words = new Set();
  for (const seg of segments) {
    if (typeof seg.word === "string" && seg.word.trim() !== "") words.add(seg.word.trim().toLowerCase());
  }
  return [...words].sort((a, b) => b.length - a.length);
}

const escapeForRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mask every whole-word match of any word in `words` inside `text` (ignores upper/lower case). */
export function censorText(text, words) {
  if (!words || words.length === 0 || !text) return text;
  // A "whole word" is not touching letters, digits, apostrophes or * on either side.
  const edge = "[^\\p{L}\\p{N}'*]";
  const pattern = new RegExp(`(^|${edge})(${words.map(escapeForRegex).join("|")})(?=$|${edge})`, "giu");
  return text.replace(pattern, (_all, before, match) => before + maskWord(match));
}

/**
 * The phrase to SHOW for one segment.
 *   censor off            -> the phrase as it is
 *   censor on             -> flagged words masked
 *   censor on, no word    -> we can't tell what to mask, so hide the whole phrase (safer than showing it)
 */
export function displayText(segment, censor, words) {
  if (!censor) return segment.text;
  if (typeof segment.word !== "string" || segment.word.trim() === "") return "[phrase hidden]";
  return censorText(segment.text, words);
}
