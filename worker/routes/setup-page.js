// GET /setup: the host's own small page. It works on a new install, before there is any trip, and with a
// new setup secret it is the way back in. Trips are made in the app (/#new), which asks for the place, the days and the kind of trip; the small
// form here is only for when the app doesn't open. Plain HTML with one script; the policy below allows that script and
// nothing else.
import { BRAND } from "../../lib/brand.js";
import { SECURITY } from "../headers.js";
import { HEAD, STYLE as LOOK, TRIPO } from "../look.js";

const STYLE = `${LOOK}h2{font-size:18px;margin:0 0 8px}label{margin-top:12px}button{margin-top:12px}button.quiet{background:none;color:var(--accent);border:1px solid var(--line)}button:disabled{opacity:.6}
section>form,details{margin-top:24px;padding-top:20px;border-top:1px solid color-mix(in srgb,var(--line) 40%,transparent)}form p{margin:8px 0 0}summary{cursor:pointer;color:var(--muted)}.go{display:block;padding:12px;border-radius:14px;background:var(--accent);color:var(--on);font-weight:600;text-align:center;text-decoration:none}li{margin:0 0 20px}ul{list-style:none;padding:0}a:not(.go){color:var(--accent)}#msg{color:var(--bad);margin:0}#msg:not(:empty){margin:8px 0}[hidden]{display:none!important}output{display:block;margin-top:16px;overflow-wrap:anywhere}`;

/** The setup secret makes one passkey. */
const SECRET_FORM = `<form id="secret"><h2>First time here?</h2><label for="s">Setup secret</label><input id="s" type="password" autocomplete="off" required>
<p>It is the SETUP_SECRET of the Worker. It works once: for the passkey you make now, which replaces any older ones.</p><button class="quiet">Continue</button></form>`;
const USED = `<p style="margin-top:20px">Lost your passkey? Set another <code>SETUP_SECRET</code> for this site on Cloudflare, then open this page again.</p>`;
/** used: the setup secret has made its passkey already. */
const body = (used) => `<h1>Host</h1><p id="msg" role="alert"></p>
<section id="in" hidden><p>For whoever runs this site. Friends join with an invitation instead.</p>
<button id="signin">Sign in with your passkey</button>
${used ? USED : SECRET_FORM}</section>
<section id="create" hidden><p>Your passkey is your face, fingerprint or device PIN. It is what opens this page from now on.</p><button id="make">Create your passkey</button></section>
<section id="home" hidden><p id="first" hidden>Your passkey works. Now make your first trip. Each trip has a passkey of its own, so you are asked to create one more.</p>
<ul id="trips"></ul><a id="newTrip" class="go" href="/#new">New trip</a>
<details><summary>If the app itself does not open</summary><form id="new"><p>This makes a trip with only a name. The rest is set later, in the trip's settings.</p><label for="name">Trip name</label><input id="name" required maxlength="60"><label for="owner">Your name</label><input id="owner" required maxlength="40" autocomplete="given-name">
<label for="slug">Page address (optional)</label><input id="slug" pattern="[a-z0-9][a-z0-9\\-]{1,38}[a-z0-9]" autocapitalize="none" placeholder="lisbon-2027"><button>Create the trip</button></form></details>
<button id="out" class="quiet">Sign out</button></section>
<output id="link" hidden></output>`;

const SCRIPT = `"use strict";
const $ = (id) => document.getElementById(id), say = (text) => { $("msg").textContent = text; };
const PROBLEMS = { unauthorized: "That didn't work. Check it and try again.", rate_limited: "Too many tries. Wait 15 minutes.", exists: "Another trip has this address." };
async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || PROBLEMS[j.error] || "Something went wrong (" + r.status + ")."), { code: j.error });
  return j;
}
const key = async (options, how) => {
  if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON) throw new Error("This browser is too old for passkeys. Update it, or use another one.");
  const c = how === "create" ? await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) })
    : await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
  return c.toJSON();
};
const confirmKey = async () => api("POST", "/api/host/passkeys/confirm", { response: await key(await api("POST", "/api/host/passkeys/options", { purpose: "confirm" })) });
async function sure(work) { try { return await work(); } catch (e) { if (e.code !== "passkey_needed") throw e; await confirmKey(); return work(); } }
function on(el, event, work) {
  el.addEventListener(event, async (e) => {
    e.preventDefault(); say("");
    const button = event === "submit" ? el.querySelector("button") : el;
    button.disabled = true;
    try { await work(); } catch (x) { say(x.name === "NotAllowedError" ? "Cancelled, or no passkey for this site here." : x.message); }
    button.disabled = false;
  });
}
function showLink(who, join) {
  const o = $("link"), a = document.createElement("a");
  a.href = join; a.textContent = join;
  o.replaceChildren(who + " It works once, for 7 days, and is shown only now: ", a);
  o.hidden = false; o.scrollIntoView();
}
async function show() {
  let me = null;
  try { me = await api("GET", "/api/host"); } catch (e) { if (e.code !== "unauthorized") throw e; }
  let trips = [], failed = false;
  // Before anything is shown: the button's text depends on it. Without the list the rest of the page still works.
  if (me && !me.passkey) try { trips = (await api("GET", "/api/trips")).trips; } catch (e) { failed = true; say("Your trips can't be listed now. " + e.message); }
  $("in").hidden = !!me && me.passkey !== "confirm"; $("create").hidden = me?.passkey !== "create"; $("home").hidden = !me || !!me.passkey;
  if (!me || me.passkey) return;
  $("first").hidden = failed || trips.length > 0; $("newTrip").textContent = failed || trips.length ? "New trip" : "Make your first trip";
  $("trips").replaceChildren(...trips.map((t) => {
    const li = document.createElement("li"), b = document.createElement("button");
    li.append(t.name + " \\u00b7 /" + t.slug + "/" + (t.status === "active" ? "" : " \\u00b7 " + t.status));
    b.className = "quiet"; b.textContent = "New invitation for its owner";
    on(b, "click", async () => { const r = await sure(() => api("POST", "/api/trips/" + t.id + "/owner-link", {})); showLink("For " + r.person.name + ", to make a new passkey (this replaces the older ones).", r.join); });
    if (t.status !== "deleted") li.append(b);
    return li;
  }));
}
if ($("secret")) on($("secret"), "submit", async () => { await api("POST", "/setup", { secret: $("s").value.trim() }); $("s").value = ""; await show(); });
on($("make"), "click", async () => { await api("POST", "/api/host/passkeys", { response: await key(await api("POST", "/api/host/passkeys/options", { purpose: "create" }), "create") }); await show(); });
on($("signin"), "click", async () => {
  const r = await api("POST", "/api/passkey", { response: await key(await api("POST", "/api/passkey/options")) });
  if (r.host) await show(); else location.href = r.slug ? "/" + r.slug + "/" : "/";
});
on($("new"), "submit", async () => {
  const r = await api("POST", "/api/trips", { name: $("name").value, owner: $("owner").value, slug: $("slug").value.trim() || undefined });
  $("new").reset(); await show(); showLink("Your trip is ready. Open this link to join it as its owner.", r.join);
});
on($("out"), "click", async () => { await api("DELETE", "/api/host"); $("link").hidden = true; await show(); });
show().catch((e) => say(e.message));`;

/** What a closed page says: why, and how to open it, first without a terminal. */
const closed = (
  why,
  min,
) => `<h1>Setup is closed</h1><p>${why} It needs at least ${min} characters: let your password manager make it, and keep it there.</p>
<p>Whoever runs this site sets it in the Cloudflare dashboard: Workers &amp; Pages, this site, Settings, Variables and Secrets, <code>SETUP_SECRET</code> (type: Secret). Or on a computer, in the folder of the code: <code>npx wrangler secret put SETUP_SECRET</code>. Then open this page again.</p>`;

let hash; // of SCRIPT, for the policy
/** @param {Request} req @param {string} secret the install's setup secret, or "" @param {number} min how long it must be @param {boolean} used whether it has made its passkey */
export async function page(req, secret, min, used) {
  const open = secret.length >= min;
  hash ||= btoa(
    String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SCRIPT)))),
  );
  const html = `<!doctype html><html lang="en">${HEAD}<title>Host · ${BRAND.name}</title><style>${STYLE}</style><main>${TRIPO}<div class="card">${open ? body(used) : closed(secret ? "The setup secret of this site is too short." : "This site has no setup secret yet.", min)}</div></main>${open ? `<script>${SCRIPT}</script>` : ""}</html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    headers: {
      ...SECURITY,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
