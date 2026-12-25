// Registers the service worker (one for the whole site) and switches to a new app version quietly the next time the app is
// in the background: never while someone looks at it. The photos kept for offline use: data/media.ts.
import { useApp } from "./data/store";
import { reloadWouldLoseWork } from "./lib/editing";

/** Run this once, as soon as the app is in the background: now, if it already is. */
function whenHidden(run: () => void) {
  if (document.visibilityState === "hidden") return run();
  const look = () => {
    if (document.visibilityState !== "hidden") return;
    document.removeEventListener("visibilitychange", look);
    run();
  };
  document.addEventListener("visibilitychange", look);
}
/** Run this once, when the form that is open now has been left. */
function whenDoneEditing(run: () => void) {
  const stop = useApp.subscribe(() => {
    if (reloadWouldLoseWork()) return;
    stop();
    run();
  });
}

/** Looks for a new version whenever the app comes back to the front. */
const lookForNewVersions = (registration: ServiceWorkerRegistration) =>
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => {});
  });

/** Loads the page again when a new version has taken over, but never while somebody uses it, or only looks at it. */
function switchVersions() {
  let reloading = false;
  // Never in the middle of an edit: what was typed would be lost. Then: when the edit is done.
  const reload = () => {
    if (reloading) return;
    if (reloadWouldLoseWork()) return whenDoneEditing(() => whenHidden(reload));
    reloading = true;
    location.reload();
  };
  // A page that came from the server itself, as on a phone's first visit, is already the newest: its first worker changes nothing.
  let isFirst = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    if (isFirst) {
      isFirst = false;
      return;
    }
    whenHidden(reload);
  });
}

let registered = false;
/** Start the service worker (sw.template.js), and use a new version of the app when it is safe to. */
export function registerSW() {
  if (registered || !("serviceWorker" in navigator)) return;
  registered = true;
  const start = async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      switchVersions();
      lookForNewVersions(registration);
    } catch (e) {
      console.warn("sw", e);
    }
  };
  if (document.readyState === "complete") start();
  else addEventListener("load", start);
}
