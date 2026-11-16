// Run with `node test/url_check.mjs`
import assert from "node:assert/strict";
import { extractVideoId } from "../js/videoUrl.js";

const ID = "dQw4w9WgXcQ";

// Formats that should work
const good = [
  `https://www.youtube.com/watch?v=${ID}`,
  `http://www.youtube.com/watch?v=${ID}`,
  `https://youtube.com/watch?v=${ID}`,
  `youtube.com/watch?v=${ID}`,                       // no https://
  `www.youtube.com/watch?v=${ID}`,
  `https://m.youtube.com/watch?v=${ID}`,
  `https://music.youtube.com/watch?v=${ID}`,
  `https://www.youtube.com/watch?v=${ID}&t=42s`,     // timestamp
  `https://www.youtube.com/watch?feature=share&v=${ID}`,
  `https://www.youtube.com/watch?v=${ID}&list=PL123&index=2`,
  `https://youtu.be/${ID}`,
  `https://youtu.be/${ID}?si=abc123`,
  `https://www.youtube.com/embed/${ID}`,
  `https://www.youtube-nocookie.com/embed/${ID}`,
  `https://www.youtube.com/shorts/${ID}`,
  `https://www.youtube.com/live/${ID}`,
  `https://www.youtube.com/watch/?v=${ID}`,          // trailing slash
  `   https://youtu.be/${ID}   `,                    // stray spaces
];
for (const url of good) assert.equal(extractVideoId(url), ID, `should accept: ${url}`);

// Things that must be rejected
const bad = [
  "", "   ", "hello", "not a url",
  "https://www.youtube.com/",                        // no video
  "https://www.youtube.com/playlist?list=PL123",     // playlist, not a video
  "https://www.youtube.com/@somechannel",
  `https://www.youtube.com/watch?v=short`,           // ID wrong length
  `https://www.youtube.com/watch?v=${ID}extra`,
  `https://notyoutube.com/watch?v=${ID}`,            // look-alike hosts
  `https://youtube.com.evil.com/watch?v=${ID}`,
  `https://evil.com/?u=youtube.com/watch?v=${ID}`,
  `https://vimeo.com/${ID}`,
  `javascript:alert(1)`,
  `ftp://youtube.com/watch?v=${ID}`,
];
for (const url of bad) assert.equal(extractVideoId(url), null, `should reject: ${JSON.stringify(url)}`);

assert.equal(extractVideoId(undefined), null);
assert.equal(extractVideoId(42), null);

console.log(`URL checks passed ✅ (${good.length} accepted, ${bad.length + 2} rejected)`);
