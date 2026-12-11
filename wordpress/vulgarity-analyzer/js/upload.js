// upload.js — sends a video file to the server, so people don't need the Video Rater page.
// It follows the server's browser-facing protocol (Alexander's API doc, "Page endpoints"):
//   1. POST /rater/v1/jobs            {filename, size}            -> {key}
//   2. PUT  /rater/v1/jobs/{key}/video?offset=N   (raw bytes)     -> {received}
//      sent in pieces ("chunks"); the last piece starts the audio extraction.
// No token is needed for these (only the Colab worker uses a token, and it must NEVER
// appear in this page). After the upload, app.js follows the job with the key we return.
//
// Everything that can be decided without a network (is this file allowed? how is it cut
// into pieces?) is a small pure function, so it's easy to test. `uploadVideo` does the
// talking and lets you pass in a fake `fetchImpl` for tests.

export const ALLOWED_EXTENSIONS = ["mp4", "mov", "m4v", "webm", "mkv", "avi", "mpg", "mpeg", "wmv", "flv", "3gp", "ts"];
export const MAX_BYTES = 10 * 1024 ** 3;       // 10 GB, the server's limit
export const CHUNK_BYTES = 8 * 1024 ** 2;      // 8 MB pieces (server allows up to 32 MB); smaller = smoother progress bar
const MAX_TRIES = 4;                           // per piece, for network hiccups

export class UploadError extends Error {}

export function fileExtension(name) {
  const dot = String(name).lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

// Checks a file BEFORE sending anything. Returns {ok:true} or {ok:false, error:"..."}.
export function checkFile(file) {
  if (!file) return { ok: false, error: "No file chosen." };
  if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name))) {
    return { ok: false, error: `".${fileExtension(file.name) || "?"}" files aren't supported. Use one of: ${ALLOWED_EXTENSIONS.join(", ")}.` };
  }
  if (!(file.size > 0)) return { ok: false, error: "That file is empty." };
  if (file.size > MAX_BYTES) return { ok: false, error: `That file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_BYTES)}.` };
  return { ok: true };
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n / 1024, i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

// Where each piece starts and ends: [{offset, end}, ...]. `end` is exclusive.
export function planChunks(size, chunkBytes = CHUNK_BYTES) {
  const chunks = [];
  for (let offset = 0; offset < size; offset += chunkBytes) {
    chunks.push({ offset, end: Math.min(offset + chunkBytes, size) });
  }
  return chunks;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Turns a WordPress-style error ({"code","message","data":{"status"}}) into a readable sentence.
async function describeFailure(response) {
  let message = "";
  try { message = (await response.json()).message ?? ""; } catch { /* body wasn't JSON */ }
  if (response.status === 413) return "The server says the file is too large, or the server is low on disk space.";
  if (response.status === 400) return message || "The server rejected this file type.";
  return message || `The server answered ${response.status}.`;
}

// Uploads `file`. Returns the job key.
//   onProgress({sent, total})  called after every piece
//   signal                     an AbortSignal, to cancel
//   fetchImpl, apiBase, chunkBytes, retryDelayMs   for tests / other servers
export async function uploadVideo(file, options = {}) {
  const {
    onProgress = () => {}, signal, fetchImpl = (...args) => fetch(...args),
    apiBase = "/wp-json/rater/v1", chunkBytes = CHUNK_BYTES, retryDelayMs = 1500,
  } = options;

  const check = checkFile(file);
  if (!check.ok) throw new UploadError(check.error);

  // 1) create the job
  let created;
  try {
    created = await fetchImpl(`${apiBase}/jobs`, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ filename: file.name, size: file.size }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new UploadError("Can't reach the server.");
  }
  if (!created.ok) throw new UploadError(await describeFailure(created));
  const { key } = await created.json();
  if (typeof key !== "string" || !key) throw new UploadError("The server didn't return a job key.");

  // 2) send the pieces, in order. If the server says it already has a different amount (409),
  //    it tells us the right offset and we continue from there.
  let offset = 0;
  onProgress({ sent: 0, total: file.size });
  while (offset < file.size) {
    const end = Math.min(offset + chunkBytes, file.size);
    const piece = file.slice(offset, end);
    let tries = 0;
    for (;;) {
      let response;
      try {
        response = await fetchImpl(`${apiBase}/jobs/${key}/video?offset=${offset}`, {
          method: "PUT", signal, body: piece,
          headers: { "Content-Type": "application/octet-stream", Accept: "application/json" },
        });
      } catch (err) {
        if (signal?.aborted) throw err;
        if (++tries >= MAX_TRIES) throw new UploadError("The connection was lost while uploading.");
        await sleep(retryDelayMs * tries);
        continue;
      }
      if (response.status === 409) {
        let body = {};
        try { body = await response.json(); } catch { /* ignore */ }
        const received = body?.data?.received;
        if (Number.isInteger(received) && received >= 0 && received <= file.size && received !== offset) {
          offset = received;               // resync, then re-cut the piece from there
          break;
        }
        throw new UploadError("The server and this page disagree about how much was uploaded.");
      }
      if (!response.ok) {
        if (response.status >= 500 && ++tries < MAX_TRIES) { await sleep(retryDelayMs * tries); continue; }
        throw new UploadError(await describeFailure(response));
      }
      offset = end;
      break;
    }
    onProgress({ sent: Math.min(offset, file.size), total: file.size });
  }
  return key;
}
