// What a first visit fetches for later: the app itself, for a start without a connection (sw-register.ts), and the trip's
// photos (media.ts). It comes when the map stands, because on a slow connection it would hold up what the person is
// looking at. main.tsx says when that is.
let waiting: (() => void)[] | null = [];

/** Run this when the first things are on the screen; at once, if they are. */
export const later = (run: () => void) => {
  if (waiting) waiting.push(run);
  else run();
};
/** They are there, or it isn't worth waiting for them any more. */
export function laterIsNow() {
  const all = waiting || [];
  waiting = null;
  for (const run of all) run();
}
