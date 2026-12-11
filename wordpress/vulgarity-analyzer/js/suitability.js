// suitability.js — turns the statistics into the words and chips on the suitability card.
// Pure function: stats + chosen audience in, plain data out (no page code).

import { AUDIENCES, SEVERITY_ORDER, SEVERITY_LABEL, SENSITIVITY_LEVELS } from "./constants.js";
import { isSuitableFor } from "./stats.js";

// ["a"] -> "a", ["a","b"] -> "a and b", ["a","b","c"] -> "a, b, and c"
function joinWords(words) {
  if (words.length <= 1) return words.join("");
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(", ")}, and ${words[words.length - 1]}`;
}

export function describeSuitability(stats, audienceName) {
  // Unknown audience name? Fall back to the first (strictest) one.
  const audience = AUDIENCES.find((a) => a.name === audienceName) ?? AUDIENCES[0];
  const verdict = AUDIENCES.find((a) => a.name === stats.verdict);
  const suitable = isSuitableFor(audience.name, stats.verdict);

  // Severities present, worst first, for the sentence: "Contains severe, strong, and mild language."
  const present = [...SEVERITY_ORDER].reverse().filter((sev) => stats.countsBySeverity[sev] > 0);
  const contains = present.length === 0
    ? "No flagged language found."
    : `Contains ${joinWords(present.map((sev) => SEVERITY_LABEL[sev].toLowerCase()))} language.`;

  // Count chips, mildest first (matches the legend), only for levels that occur.
  const chips = SEVERITY_ORDER
    .filter((sev) => stats.countsBySeverity[sev] > 0)
    .map((sev) => ({ severity: sev, count: stats.countsBySeverity[sev], label: `${stats.countsBySeverity[sev]} ${sev}` }));

  // If the slider hides some flags, say so, so a "clean" result isn't misleading.
  const level = SENSITIVITY_LEVELS.find((l) => l.value === stats.sensitivity);
  const note = level && level.value !== SENSITIVITY_LEVELS[0].value
    ? `Sensitivity: ${level.label}.`
    : null;

  return {
    suitable,
    verdict: stats.verdict,
    headline: suitable ? `Suitable for ${audience.phrase}` : `Not for ${audience.phrase}`,
    detail: `${verdict.rating} ${contains}`,
    chips,
    note,
  };
}
