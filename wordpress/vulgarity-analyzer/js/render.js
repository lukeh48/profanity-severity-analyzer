// render.js — builds pieces of the page from data. No calculations and no data
// loading here: just "given this data, put these elements on the page".
// We use textContent (never innerHTML) so text from the model can't inject HTML.

import { SEVERITY_ORDER, SEVERITY_LABEL, SEVERITY_COLOR, SEVERITY_TEXT_COLOR } from "./constants.js";
import { formatTime } from "./timeline.js";

// Tiny helper: make("p", "card-note", "Hello") -> <p class="card-note">Hello</p>
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Color a badge/chip with a severity's background and matching text color.
function paint(node, severity) {
  node.style.backgroundColor = SEVERITY_COLOR[severity];
  node.style.color = SEVERITY_TEXT_COLOR[severity];
}

// ----- one-time setup -----
export function renderAudienceOptions(select, audiences, selectedName) {
  select.replaceChildren(...audiences.map((a) => {
    const option = make("option", "", a.name);
    option.value = a.name;
    option.selected = a.name === selectedName;
    return option;
  }));
}

export function renderSensitivityTicks(container, levels) {
  container.replaceChildren(...levels.map((l) => make("span", "slider-tick", l.label)));
}

export function setActiveTick(container, index) {
  [...container.children].forEach((tick, i) => tick.classList.toggle("is-active", i === index));
}

export function renderLegend(list) {
  list.replaceChildren(...SEVERITY_ORDER.map((sev) => {
    const item = make("li", "legend-item");
    const swatch = make("span", "swatch");
    swatch.style.backgroundColor = SEVERITY_COLOR[sev];
    item.append(swatch, SEVERITY_LABEL[sev]);
    return item;
  }));
}

// ----- redrawn whenever the data changes -----
// markers: from toTimelineMarkers(); ticks: from timelineTicks()
export function renderTimeline(els, markers, ticks, onSeek) {
  els.track.querySelectorAll(".marker").forEach((m) => m.remove()); // clear old markers

  for (const m of markers) {
    const button = make("button", "marker");   // a real button: keyboard + screen reader friendly
    button.type = "button";
    button.style.left = `${m.positionPct}%`;
    button.style.width = `${m.widthPct}%`;
    button.style.backgroundColor = m.color;
    button.title = m.tooltip;                  // hover text
    button.setAttribute("aria-label", m.ariaLabel);
    button.addEventListener("click", () => onSeek(m.startSec));
    els.track.append(button);
  }

  els.ticks.replaceChildren(...ticks.map((t, i) => {
    const tick = make("span", "tick", t.label);
    tick.style.left = `${t.positionPct}%`;
    if (i === 0) tick.classList.add("tick-first");
    if (i === ticks.length - 1) tick.classList.add("tick-last");
    return tick;
  }));
}

// textFor(segment) decides which words to show for each moment (so the page can censor them).
export function renderMoments(list, segments, onSeek, textFor = (s) => s.text) {
  const sorted = [...segments].sort((a, b) => a.start_time - b.start_time);

  if (sorted.length === 0) {
    list.replaceChildren(make("li", "moments-empty", "No flagged moments at this sensitivity."));
    return;
  }

  list.replaceChildren(...sorted.map((seg) => {
    const time = formatTime(seg.start_time);
    const row = make("li", "moment");

    const badge = make("span", "badge", SEVERITY_LABEL[seg.severity]);
    paint(badge, seg.severity);

    const text = make("p", "moment-text", `"${textFor(seg)}"`);
    if (seg.context) text.append(make("span", "moment-context", ` · ${seg.context}`));

    const jump = make("button", "btn-secondary jump", "Jump");
    jump.type = "button";
    jump.setAttribute("aria-label", `Jump to ${time}`);
    jump.addEventListener("click", () => onSeek(seg.start_time));

    // The time gets its own class names so CSS can lay the row out in a grid.
    row.append(make("span", "moment-time", time), badge, text, jump);
    return row;
  }));
}

export function renderSuitability(els, info) {
  els.headline.textContent = info.headline;
  els.detail.textContent = info.detail;
  els.note.textContent = info.note ?? "";
  els.note.hidden = !info.note;
  els.chips.replaceChildren(...info.chips.map((c) => {
    const chip = make("li", "badge", c.label);
    paint(chip, c.severity);
    return chip;
  }));
}
