// videoUrl.js — pulls the 11-character video ID out of whatever the user pasted.
// Pure function: text in, ID (or null) out. No page code, so it's easy to test.

// Only these websites count as YouTube. We check the hostname EXACTLY, so
// look-alikes such as "youtube.com.evil.com" or "notyoutube.com" are rejected.
const YOUTUBE_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "youtube-nocookie.com", "www.youtube-nocookie.com",
]);
const SHORT_HOST = "youtu.be";

// A video ID is exactly 11 letters, digits, "-" or "_".
const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function extractVideoId(input) {
  if (typeof input !== "string") return null;

  let text = input.trim();
  if (!text) return null;

  // Let people paste "youtube.com/watch?v=..." without "https://".
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "https://" + text;

  let url;
  try {
    url = new URL(text);               // the browser's built-in URL parser
  } catch {
    return null;                       // not a valid web address at all
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, ""); // drop any trailing slash
  let candidate = null;

  if (host === SHORT_HOST) {
    // https://youtu.be/VIDEO_ID
    candidate = path.split("/")[1];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (path === "/watch") {
      // https://www.youtube.com/watch?v=VIDEO_ID&...
      candidate = url.searchParams.get("v");
    } else {
      // https://www.youtube.com/embed/ID   /shorts/ID   /live/ID   /v/ID
      const match = path.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/);
      if (match) candidate = match[1];
    }
  }

  return candidate && ID_PATTERN.test(candidate) ? candidate : null;
}
