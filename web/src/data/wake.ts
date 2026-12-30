// What the phone does while the app is open, and what the app does then: it goes to the background and comes back, the
// connection goes and returns, a day ends.
import { tripToday } from "../lib/places";
import { checkConnection, connect, dropConnection, forgetFailures } from "./live";
import { memory } from "./memory";
import { followToday, publish } from "./publish";
import { flush, forgetSendFailures } from "./send";
import { useApp } from "./store";
import { LIVE_WITHIN, needsCatchUp, persistNow, refresh, refreshUnlessLive } from "./sync";

/** From the start on, once. */
export function followThePhone() {
  // Back in the app. Every request counts toward the free daily limit, so: one check however many events fire
  // (focus and visibilitychange come together), and no catch-up when the live socket is still alive (nothing was
  // missed). A socket that died in the background is replaced, and the new one catches up when it opens.
  let wakeTimer: number | undefined;
  const wake = () => {
    clearTimeout(wakeTimer);
    wakeTimer = window.setTimeout(wakeNow, 300);
  };
  document.addEventListener("visibilitychange", wake);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistNow();
  });
  // Midnight at the trip: another day of it, and on check-in day the home moves to the next stay (checked when the app
  // comes back, and every minute).
  const newDay = () => {
    if (tripToday() !== useApp.getState().today) publish();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    newDay();
    followToday();
  });
  window.setInterval(newDay, 60_000);
  addEventListener("online", () => {
    forgetFailures();
    forgetSendFailures();
    wake();
  });
  addEventListener("offline", dropConnection);
  addEventListener("focus", wake);
  // Safety net if the live socket stays down: catch up slowly while the app is on screen. And open it again, and send what
  // waits: a browser doesn't always say "online" (Firefox after a start without a connection).
  setInterval(() => {
    if (useApp.getState().live || !navigator.onLine || document.visibilityState !== "visible") return;
    refresh();
    connect();
    flush();
  }, 60_000);
}
/** The app is in front of the person again. */
function wakeNow() {
  if (document.visibilityState !== "visible" || memory.over) return;
  flush();
  if (needsCatchUp() && navigator.onLine) refresh(); // one failed, or was long ago: now
  if (checkConnection()) return;
  connect();
  // The live service unreachable (or the phone offline): catch up over HTTP instead.
  window.setTimeout(refreshUnlessLive, LIVE_WITHIN);
}
