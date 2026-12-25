// Before the app: what this page shows when the app itself doesn't start. In the first minute after a deploy Cloudflare may
// still answer with files of the version before, so that the page and its code don't fit together. Then the page is loaded
// again, a few times by itself, and after that when the person asks. In a browser that is too old for the app it says that
// instead: loading again wouldn't help. No part of the build, and in the JavaScript of old browsers: it must work without
// the app.
(function () {
  var KEY = "tm.starts"; // sessionStorage: how often the page was loaded again
  var WAITS = [2, 5, 15, 30]; // seconds before each try
  var said = false;

  /** A line in place of the app, without its styles (they may not be there). */
  function line(id, text) {
    var p = document.createElement("p");
    p.id = id;
    p.setAttribute("role", "status");
    p.style.cssText = "margin:0 auto;max-width:34rem;padding:30vh 24px 0;text-align:center;font:16px/1.5 system-ui,sans-serif";
    p.textContent = text;
    return p;
  }

  /* ---------- a browser that is too old ---------- */
  /** Whether something is missing that the app can't do without. The newest of these came with Safari and iOS 15.4, Chrome 98
   *  and Firefox 98. (What newer ones have, the app adds itself: web/src/lib/old-browsers.ts.) */
  function isTooOld() {
    var dialog = window.HTMLDialogElement;
    return !(Object.hasOwn && Array.prototype.at && window.structuredClone && dialog && dialog.prototype.showModal);
  }
  function sayTooOld() {
    var root = document.getElementById("root");
    if (said || !root) return;
    said = true;
    var message =
      "This browser is too old for this page. It needs Safari or iOS 15.4, Chrome 98 or Firefox 98, or a newer one. " +
      "Update it, or open this link in another browser or on another device.";
    var text = line("too-old", message);
    var words = document.getElementById("before-app"); // the home page's (worker/home-page.js): they stay, below this
    if (words) text.style.padding = "24px 0";
    (words || root).insertBefore(text, (words || root).firstChild);
  }
  if (isTooOld()) {
    window.tmTooOld = true; // web/src/main.tsx then doesn't start the app
    document.addEventListener("readystatechange", sayTooOld); // the page is there, and its code has not run yet
    return;
  }

  // A trip's address: its page has the colours of the map and the list from the start (web/src/styles/base.css).
  if (location.pathname !== "/") document.documentElement.classList.add("trip-page");

  /* ---------- a page that didn't load completely ---------- */
  /** Counts this failure and answers how many came before it. */
  function countFailure() {
    var before;
    try {
      before = Number(sessionStorage.getItem(KEY)) || 0;
      sessionStorage.setItem(KEY, String(before + 1));
    } catch (e) {
      before = WAITS.length; // nothing can be counted: not by itself, or it might never end
    }
    return before;
  }

  function failed() {
    var root = document.getElementById("root");
    var started = root && root.firstChild && !root.querySelector("#starting, #before-app"); // (words of worker/home-page.js)
    if (said || !root || started) return;
    said = true;
    var before = countFailure();
    var byItself = before < WAITS.length;

    var text = line("starting", byItself ? "Getting the newest version… " : "The page didn’t load completely. ");
    var link = document.createElement("a");
    link.href = location.href;
    link.textContent = "Reload";
    link.onclick = function (e) {
      e.preventDefault();
      location.reload();
    };
    text.appendChild(link);
    root.replaceChildren(text);
    if (byItself)
      setTimeout(function () {
        location.reload();
      }, WAITS[before] * 1000);
  }

  // A script or style of the page that didn't come (such errors don't bubble, so: on the way down).
  function onError(e) {
    var from = e.target;
    var isScript = from && from.tagName === "SCRIPT";
    var isStyle = from && from.tagName === "LINK" && from.rel === "stylesheet";
    if (!isScript && !isStyle) return;
    if (document.body && document.getElementById("root")) failed();
    else addEventListener("DOMContentLoaded", failed);
  }
  addEventListener("error", onError, true);
  // main.tsx says so when a later part didn't come, and when all is well.
  addEventListener("tm:failed", failed);
  // (After a failure the count stays: were a style gone for good, this would never end.)
  addEventListener("tm:started", function () {
    if (said) return;
    try {
      sessionStorage.removeItem(KEY);
    } catch (e) {
      /* no storage */
    }
  });
})();
