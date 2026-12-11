// render.js — builds the page's pieces. It only DRAWS what it is given: no calculations, no network.
// Text from the server or the visitor (file names!) is always put in with textContent, never as HTML.

import { SEVERITY_ORDER, SEVERITY_LABEL, SEVERITY_COLOR } from "./analyzer.js";
import { donutArcs, DONUT } from "./donut.js";
import { describeCounts, formatDuration } from "./summary.js";

// Colours for the four ratings. The rating's NAME is always written next to its colour, so colour never carries the meaning alone.
export const AUDIENCE_COLOR = { Kids: "#69DB7C", Teens: "#74C0FC", Workplace: "#B197FC", Adults: "#FF8787" };
const colorOf = (name) => AUDIENCE_COLOR[name] ?? "#B6BFCA";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) if (child) node.append(child);
  return node;
}
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

export function paintPill(node, name) {
  node.textContent = name;
  node.style.background = colorOf(name);
}

// The ring chart: one arc per severity that has flags, the total in the middle.
export function renderDonut(box, counts) {
  const { size, radius, stroke } = DONUT;
  const middle = size / 2;
  const total = SEVERITY_ORDER.reduce((n, s) => n + counts[s], 0);
  const picture = svg("svg", { viewBox: `0 0 ${size} ${size}`, class: "donut", role: "img", "aria-label": describeCounts(counts) });

  picture.append(svg("circle", { cx: middle, cy: middle, r: radius, fill: "none", stroke: "var(--track)", "stroke-width": stroke }));
  const circumference = 2 * Math.PI * radius;
  for (const arc of donutArcs(counts)) {
    picture.append(svg("circle", {
      cx: middle, cy: middle, r: radius, fill: "none", stroke: SEVERITY_COLOR[arc.severity], "stroke-width": stroke,
      "stroke-dasharray": `${arc.length} ${circumference - arc.length}`, "stroke-dashoffset": arc.offset,
      transform: `rotate(-90 ${middle} ${middle})`,       // start at 12 o'clock
    }));
  }
  const number = svg("text", { x: middle, y: middle + 2, "text-anchor": "middle", class: "donut-total" });
  number.textContent = String(total);
  const caption = svg("text", { x: middle, y: middle + 18, "text-anchor": "middle", class: "donut-caption" });
  caption.textContent = total === 1 ? "flag" : "flags";
  picture.append(number, caption);
  box.replaceChildren(picture);
}

// Mild — 8 / Strong — 3 / Severe — 1 (all three always listed, even at 0)
export function renderDonutLegend(list, counts) {
  list.replaceChildren(...SEVERITY_ORDER.map((s) => el("li", { class: "legend-row" },
    el("span", { class: "swatch", style: `background:${SEVERITY_COLOR[s]}`, "aria-hidden": "true" }),
    el("span", { class: "legend-name", text: SEVERITY_LABEL[s] }),
    el("span", { class: "legend-count", text: String(counts[s]) }),
  )));
}

// ✓ Kids  ✗ Teens ... with the words "Fine for" / "Not for" hidden visually but read by screen readers
export function renderFit(list, audiences) {
  list.replaceChildren(...audiences.map((a) => el("li", { class: `fit ${a.ok ? "is-ok" : "is-no"}` },
    el("span", { class: "fit-mark", text: a.ok ? "✓" : "✗", "aria-hidden": "true" }),
    el("span", { class: "visually-hidden", text: a.ok ? "Fine for " : "Not for " }),
    a.name,
  )));
}

export function renderResult(els, { name, summary, analyzerLink }) {
  els.name.textContent = name;
  paintPill(els.verdict, summary.verdict);
  els.sentence.textContent = summary.rating;
  renderFit(els.fit, summary.audiences);
  renderDonut(els.donutBox, summary.counts);
  renderDonutLegend(els.legend, summary.counts);
  const length = formatDuration(summary.duration);
  els.meta.textContent = [length && `Length ${length}`, describeCounts(summary.counts)].filter(Boolean).join(" · ");
  if (analyzerLink) { els.fullLink.href = analyzerLink; els.fullLink.hidden = false; } else els.fullLink.hidden = true;
  els.result.hidden = false;
}

// The filter buttons: "All (7)", "Kids (2)", ... Radio buttons, so arrow keys work and screen readers say which is chosen.
export function renderFilter(row, names, counts, selected, onPick) {
  row.replaceChildren(...["All", ...names].map((name) => {
    const input = el("input", { type: "radio", name: "rating-filter", value: name });
    input.checked = name === selected;
    input.addEventListener("change", () => onPick(name));
    return el("label", { class: "filter-chip" }, input, el("span", { text: `${name} (${counts[name] ?? 0})` }));
  }));
}

function shortDate(ms) {
  const d = new Date(ms), now = new Date();
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

// rows: [{entry, verdict, total}], handlers: {onShow(entry), onRemove(entry)}
export function renderRecentList(list, rows, { selectedKey, linkFor, onShow, onRemove }) {
  list.replaceChildren(...rows.map(({ entry, verdict }) => {
    const pill = el("span", { class: "verdict-pill small" }); paintPill(pill, verdict);
    const total = entry.counts.mild + entry.counts.strong + entry.counts.severe;
    const meta = [formatDuration(entry.duration), total === 0 ? "No flags" : `${total} ${total === 1 ? "flag" : "flags"}`, shortDate(entry.savedAt)].filter(Boolean).join(" · ");

    const show = el("button", { type: "button", class: "btn-secondary compact", text: "Show rating", "aria-label": `Show rating for ${entry.filename}` });
    show.addEventListener("click", () => onShow(entry));
    const remove = el("button", { type: "button", class: "btn-secondary compact danger", text: "Remove", "aria-label": `Remove ${entry.filename} from my list` });
    remove.addEventListener("click", () => onRemove(entry));
    const href = linkFor(entry);
    const full = href ? el("a", { class: "btn-secondary compact link-btn", href, target: "_top", text: "Full analysis", "aria-label": `Open full analysis of ${entry.filename}` }) : null;

    const item = el("li", { class: "recent-item" }, pill,
      el("div", { class: "recent-main" }, el("p", { class: "recent-name", text: entry.filename }), el("p", { class: "recent-meta", text: meta })),
      el("div", { class: "recent-actions" }, show, full, remove));
    if (entry.key === selectedKey) item.setAttribute("aria-current", "true");
    return item;
  }));
}
