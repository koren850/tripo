// Before the app: what this page shows when the app itself doesn't start. In the first minute after a deploy Cloudflare may
// still answer with files of the version before, so that the page and its code don't fit together. Then the page is loaded
// again, a few times by itself, and after that when the person asks. No part of the build: it must work without the app.
(function () {
  var KEY = "tm.starts"; // sessionStorage: how often the page was loaded again
  var WAITS = [2, 5, 15, 30]; // seconds before each try
  var said = false;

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

    var text = document.createElement("p");
    text.id = "starting";
    text.setAttribute("role", "status");
    text.style.cssText = "margin:0;padding:30vh 24px 0;text-align:center;font:16px/1.5 system-ui,sans-serif";
    text.textContent = byItself ? "Getting the newest version… " : "The page didn’t load completely. ";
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
