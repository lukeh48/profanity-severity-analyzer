// linkImport.js — analyze a video from a link: a direct file link (https://site.com/clip.mp4) or a YouTube video.
// The SERVER downloads the video (browsers aren't allowed to), a few MB per "step", and we
// just ask it to take step after step while showing progress. The server side lives in the
// plugin: includes/link-import.php. Like upload.js, it returns the job key when finished,
// and `fetchImpl` can be replaced with a fake for tests.

export class LinkError extends Error {}

// Is this text a web link to a page or file (as opposed to a job key)?
export function looksLikeWebLink(text) {
  return /^https?:\/\/\S+$/i.test(String(text).trim());
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readError(response) {
  try { const body = await response.json(); if (body?.message) return body.message; } catch { /* not JSON */ }
  return `The server answered ${response.status}.`;
}

export async function importFromLink(url, options = {}) {
  const {
    onProgress = () => {}, signal, fetchImpl = (...args) => fetch(...args),
    apiBase = "/wp-json/vulgarity/v1", retryDelayMs = 1500, pollMs = 2000,
  } = options;
  const post = (path, body) => fetchImpl(`${apiBase}${path}`, {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // 1) tell the server which link; it checks it and creates the job
  let started;
  try { started = await post("/import", { url: url.trim() }); }
  catch (err) { if (signal?.aborted) throw err; throw new LinkError("Can't reach the server."); }
  if (started.status === 404) throw new LinkError("This server doesn't support link imports yet (the plugin needs updating).");
  if (!started.ok) throw new LinkError(await readError(started));
  const first = await started.json();

  // A YouTube link: the server downloads it in the background and gives us a "ticket".
  // We ask about the ticket every couple of seconds until the video is ready.
  let { key, size, filename } = first;
  if (first.ticket) {
    for (;;) {
      onProgress({ phase: "fetching", percent: first.percent ?? 0 });
      await sleep(pollMs);
      let status;
      try { status = await fetchImpl(`${apiBase}/import/status/${first.ticket}`, { signal, headers: { Accept: "application/json" } }); }
      catch (err) { if (signal?.aborted) throw err; continue; }               // a network blip: just ask again
      if (!status.ok) throw new LinkError(await readError(status));
      const body = await status.json();
      if (body.phase === "ready") { ({ key, size, filename } = body); break; }
      first.percent = body.percent;
    }
  }
  if (typeof key !== "string" || !key) throw new LinkError("The server didn't return a job key.");
  onProgress({ sent: 0, total: size, filename });

  // 2) keep asking for the next step until the server says it has the whole video
  let tries = 0;
  for (;;) {
    let response;
    try { response = await post(`/import/${key}/step`); }
    catch (err) {
      if (signal?.aborted) throw err;
      if (++tries >= 4) throw new LinkError("The connection was lost while importing.");
      await sleep(retryDelayMs * tries);
      continue;
    }
    if (response.status === 429) { await sleep(retryDelayMs); continue; }          // "still busy": just wait
    if (response.status >= 500 && response.status !== 502 && ++tries < 4) { await sleep(retryDelayMs * tries); continue; }
    if (response.status === 502 && ++tries < 3) { await sleep(retryDelayMs * tries); continue; }   // the other site hiccuped: retry twice
    if (!response.ok) throw new LinkError(await readError(response));
    tries = 0;
    const { received, done } = await response.json();
    onProgress({ sent: Math.min(received, size), total: size, filename });
    if (done) return key;
  }
}
