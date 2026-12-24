// GET /setup: the host's own small page. It works on a new install, before there is any trip, and with a new setup secret
// it is the way back in. Trips are made in the app (/#new), which asks for the place, the days and the kind of trip; the
// small form here is only for when the app doesn't open. Plain HTML. Its program is static/setup.js, a file of its own;
// the policy below allows scripts of this site only, and nothing from anywhere else.
import { BRAND } from "../../lib/brand.js";
import { SECURITY } from "../headers.js";
import { HEAD, STYLE as LOOK, TRIPO } from "../look.js";

const STYLE = `${LOOK}
h2 { font-size: 18px; margin: 0 0 8px; }
label { margin-top: 12px; }
button { margin-top: 12px; }
button.quiet { background: none; color: var(--accent); border: 1px solid var(--line); }
button:disabled { opacity: 0.6; }
section > form, details { margin-top: 24px; padding-top: 20px; border-top: 1px solid color-mix(in srgb, var(--line) 40%, transparent); }
form p { margin: 8px 0 0; }
summary { cursor: pointer; color: var(--muted); }
.go { display: block; padding: 12px; border-radius: 14px; background: var(--accent); color: var(--on); font-weight: 600; text-align: center; text-decoration: none; }
ul { list-style: none; padding: 0; }
li { margin: 0 0 20px; }
#msg { color: var(--bad); margin: 0; }
#msg:not(:empty) { margin: 8px 0; }
[hidden] { display: none !important; }
output { display: block; margin-top: 16px; overflow-wrap: anywhere; }
`;

/** The setup secret makes one passkey. */
const SECRET_FORM = `
<form id="secret">
  <h2>First time here?</h2>
  <label for="s">Setup secret</label>
  <input id="s" type="password" autocomplete="off" required>
  <p>It is the SETUP_SECRET of the Worker. It works once: for the passkey you make now, which replaces any older ones.</p>
  <button class="quiet">Continue</button>
</form>`;
const USED = `
<p style="margin-top:20px">Lost your passkey? Set another <code>SETUP_SECRET</code> for this site on Cloudflare, then open this page again.</p>`;
/** An open page: a section each for signing in, for making the passkey and for the host who is in. setup.js shows the
 *  one that fits. used: the setup secret has made its passkey already. */
const body = (used) => `
<h1>Host</h1>
<p id="msg" role="alert"></p>
<p id="wait">One moment… If this stays, load the page again.</p>
<section id="in" hidden>
  <p>For whoever runs this site. Friends join with an invitation instead.</p>
  <button id="signin">Sign in with your passkey</button>
  ${used ? USED : SECRET_FORM}
</section>
<section id="create" hidden>
  <p>Your passkey is your face, fingerprint or device PIN. It is what opens this page from now on.</p>
  <button id="make">Create your passkey</button>
</section>
<section id="home" hidden>
  <p id="first" hidden>Your passkey works. Now make your first trip. Each trip has a passkey of its own, so you are asked to create one more.</p>
  <ul id="trips"></ul>
  <a id="newTrip" class="go" href="/#new">New trip</a>
  <details>
    <summary>If the app itself does not open</summary>
    <form id="new">
      <p>This makes a trip with only a name. The rest is set later, in the trip's settings.</p>
      <label for="name">Trip name</label>
      <input id="name" required maxlength="60">
      <label for="owner">Your name</label>
      <input id="owner" required maxlength="40" autocomplete="given-name">
      <label for="slug">Page address (optional)</label>
      <input id="slug" pattern="[a-z0-9][a-z0-9\\-]{1,38}[a-z0-9]" autocapitalize="none" placeholder="lisbon-2027">
      <button>Create the trip</button>
    </form>
  </details>
  <button id="out" class="quiet">Sign out</button>
</section>
<output id="link" hidden></output>`;

/** What a closed page says: why, and how to open it, first without a terminal. */
const closed = (why, min) => `
<h1>Setup is closed</h1>
<p>${why} It needs at least ${min} characters: let your password manager make it, and keep it there.</p>
<p>Whoever runs this site sets it in the Cloudflare dashboard: Workers &amp; Pages, this site, Settings, Variables and Secrets, <code>SETUP_SECRET</code> (type: Secret). Or on a computer, in the folder of the code: <code>npx wrangler secret put SETUP_SECRET</code>. Then open this page again.</p>`;

const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** @param {Request} req @param {string} secret the install's setup secret, or "" @param {number} min how long it must be @param {boolean} used whether it has made its passkey */
export function page(req, secret, min, used) {
  const isOpen = secret.length >= min;
  const why = secret ? "The setup secret of this site is too short." : "This site has no setup secret yet.";
  const html = `<!doctype html>
<html lang="en">${HEAD}<title>Host · ${BRAND.name}</title><style>${STYLE}</style>
<main>${TRIPO}<div class="card">${isOpen ? body(used) : closed(why, min)}</div></main>
${isOpen ? `<script src="/setup.js"></script>` : ""}</html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    headers: {
      ...SECURITY,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": POLICY,
    },
  });
}
