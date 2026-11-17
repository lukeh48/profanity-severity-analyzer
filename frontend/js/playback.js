// playback.js — the "current position in the video", and the one function the
// timeline and Jump buttons call to move it.
//
// RIGHT NOW there is no real player, so seekTo just updates a number and the
// timeline's progress bar follows it. When the YouTube player is added, seekTo
// will ALSO call player.seekTo(...), and the player will report its real time
// back into here. The timeline and buttons won't need to change.

let currentTime = 0;
const listeners = new Set();

export function getCurrentTime() {
  return currentTime;
}

export function seekTo(seconds) {
  currentTime = Math.max(0, seconds);
  for (const fn of listeners) fn(currentTime);
}

// Register a function to run whenever the position changes.
export function onTimeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
