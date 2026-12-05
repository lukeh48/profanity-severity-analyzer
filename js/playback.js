// playback.js — the "current position in the video", shared by the timeline,
// the Jump buttons, and the player.
//
//   setTime(t)  : the player reports where it is (the timeline's gray fill follows it)
//   seekTo(t)   : the timeline/Jump buttons ask to move; this moves the real player
//   attachPlayer: hands over the real player (see player.js)

let currentTime = 0;
let player = null;
const listeners = new Set();

export function attachPlayer(p) {
  player = p;
}

export function getCurrentTime() {
  return player ? player.getCurrentTime() : currentTime;
}

export function setTime(seconds) {
  currentTime = Math.max(0, seconds);
  for (const fn of listeners) fn(currentTime);
}

export function seekTo(seconds) {
  const t = Math.max(0, seconds);
  if (player) player.seekTo(t);
  setTime(t);   // update the timeline right away, without waiting for the player
}

// Register a function to run whenever the position changes.
export function onTimeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
