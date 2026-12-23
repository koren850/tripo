// Before the app: what this page shows when the app itself doesn't start. In the first minute after a deploy Cloudflare may
// still answer with files of the version before, so that the page and its code don't fit together. Then the page is loaded
// again, a few times by itself, and after that when the person asks. No part of the build: it must work without the app.
(function () {
  var KEY = "tm.starts", waits = [2, 5, 15, 30], said = false; // seconds
  function failed() {
    var root = document.getElementById("root");
    if (said || !root || (root.firstChild && !root.querySelector("#starting"))) return; // the app is there
    said = true;
    var n = waits.length;
    try { n = Number(sessionStorage.getItem(KEY)) || 0; sessionStorage.setItem(KEY, String(n + 1)); } catch (e) { /* no storage: not by itself, or it might never end */ }
    var p = document.createElement("p"), a = document.createElement("a");
    p.id = "starting";
    p.setAttribute("role", "status");
    p.style.cssText = "margin:0;padding:30vh 24px 0;text-align:center;font:16px/1.5 system-ui,sans-serif";
    p.textContent = n < waits.length ? "Getting the newest version… " : "The page didn’t load completely. ";
    a.href = location.href;
    a.textContent = "Reload";
    a.onclick = function (e) { e.preventDefault(); location.reload(); };
    p.appendChild(a);
    root.replaceChildren(p);
    if (n < waits.length) setTimeout(function () { location.reload(); }, waits[n] * 1000);
  }
  // A script or style of the page that didn't come (such errors don't bubble, so: on the way down).
  addEventListener("error", function (e) { var t = e.target; if (t && (t.tagName === "SCRIPT" || t.tagName === "LINK" && t.rel === "stylesheet")) { if (document.body && document.getElementById("root")) failed(); else addEventListener("DOMContentLoaded", failed); } }, true);
  // main.tsx says so when a later part didn't come, and when all is well.
  addEventListener("tm:failed", failed);
  // (After a failure the count stays: were a style gone for good, this would never end.)
  addEventListener("tm:started", function () { if (said) return; try { sessionStorage.removeItem(KEY); } catch (e) { /* no storage */ } });
})();
