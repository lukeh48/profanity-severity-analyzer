// player.js — a thin wrapper around the HTML5 <video> element.
// The rest of the app only uses these methods, never the <video> directly, so a
// YouTube player could be added later behind the same methods.

export function createVideoPlayer(video) {
  const timeListeners = new Set();
  let readyCallback = null;
  let errorCallback = null;
  let timer = null;

  const emitTime = () => { for (const fn of timeListeners) fn(video.currentTime); };

  // The browser's own "timeupdate" event only fires ~4 times a second, which is too
  // coarse for muting single words. While the video is playing we also check every 100 ms.
  const startTimer = () => { if (!timer) timer = setInterval(emitTime, 100); };
  const stopTimer = () => { clearInterval(timer); timer = null; };

  video.addEventListener("play", startTimer);
  video.addEventListener("pause", () => { stopTimer(); emitTime(); });
  video.addEventListener("ended", () => { stopTimer(); emitTime(); });
  video.addEventListener("seeked", emitTime);
  video.addEventListener("timeupdate", emitTime);
  video.addEventListener("loadedmetadata", () => readyCallback?.());
  video.addEventListener("error", () => {
    if (video.getAttribute("src")) errorCallback?.();   // ignore the "error" from clearing the video
  });

  const getDuration = () => (Number.isFinite(video.duration) ? video.duration : null);

  return {
    load(url) { video.src = url; },
    unload() { video.pause(); video.removeAttribute("src"); video.load(); },
    seekTo(seconds) { video.currentTime = seconds; },
    getCurrentTime: () => video.currentTime,
    setMuted(muted) { video.muted = muted; },
    isMuted: () => video.muted,
    getDuration,
    onTime(fn) { timeListeners.add(fn); return () => timeListeners.delete(fn); },
    onReady(fn) { readyCallback = fn; },
    onError(fn) { errorCallback = fn; },

    // Resolves with the video's duration once the browser has read its metadata.
    whenReady(timeoutMs = 15000) {
      return new Promise((resolve, reject) => {
        if (video.readyState >= 1) { resolve(getDuration()); return; }
        const cleanup = () => {
          clearTimeout(timeout);
          video.removeEventListener("loadedmetadata", onReady);
          video.removeEventListener("error", onFail);
        };
        const onReady = () => { cleanup(); resolve(getDuration()); };
        const onFail = () => { cleanup(); reject(new Error("The video couldn't be loaded.")); };
        const timeout = setTimeout(() => { cleanup(); reject(new Error("Timed out loading the video.")); }, timeoutMs);
        video.addEventListener("loadedmetadata", onReady);
        video.addEventListener("error", onFail);
      });
    },
  };
}
