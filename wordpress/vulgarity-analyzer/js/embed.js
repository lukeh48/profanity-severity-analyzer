// embed.js — only matters when the analyzer is shown INSIDE another page (an <iframe>, which
// is how the [vulgarity_analyzer] shortcode puts it on a WordPress page). It tells that page
//   1) how tall the analyzer currently is, so the frame can grow instead of getting its own scrollbar, and
//   2) which job is open, so the web address of the outer page can be shared.
// Opened on its own, none of this does anything.

const embedded = window.parent !== window;
const send = (message) => window.parent.postMessage(message, location.origin);   // same website only

export function reportHeightToParent() {
  if (!embedded || typeof ResizeObserver === "undefined") return;
  const tell = () => send({ type: "va-height", height: Math.ceil(document.body.getBoundingClientRect().height) });
  new ResizeObserver(tell).observe(document.body);    // fires whenever the content gets taller or shorter
  tell();
}

export function reportJobToParent(key) {
  if (embedded) send({ type: "va-job", key });
}
