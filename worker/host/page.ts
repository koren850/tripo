// GET /setup: the host's own small page. It works on a new install, before there is any trip, and with a new setup secret
// it is the way back in. Trips are made in the app (/#new), which asks for the place, the days and the kind of trip; the
// small form here is only for when the app doesn't open. Plain HTML. Its program is static/setup.js, a file of its own;
// the policy below allows scripts of this site only, and nothing from anywhere else. page(), at the end, puts it together.
import { BRAND } from "../../lib/brand.ts";
import { SECURITY } from "../headers.ts";
import { LOGO, STYLE as LOOK, head } from "../look.ts";

/** How long the setup secret must be, in characters. */
export const MIN_SECRET = 20;

const STYLE = `${LOOK}
label { margin-top: 12px; }
button { margin-top: 12px; }
button.quiet { background: none; color: var(--accent); border: 1px solid var(--line); }
button:disabled { opacity: 0.6; }
.more, details { margin-top: 24px; padding-top: 20px; border-top: 1px solid color-mix(in srgb, var(--line) 40%, transparent); }
form p { margin: 8px 0 0; }
.more p { margin: 0; }
input::placeholder { color: var(--muted); }
summary { cursor: pointer; color: var(--muted); }
ul { list-style: none; padding: 0; }
li { margin: 0 0 20px; overflow-wrap: anywhere; }
.rescue { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.rescue button { flex: none; width: auto; margin-top: 4px; padding: 0 16px; }
.rescue p { flex: 1 1 11rem; margin: 0; font-size: 14px; line-height: 1.4; }
#msg { color: var(--bad); margin: 0; }
#msg:not(:empty) { margin: 8px 0; }
[hidden] { display: none !important; }
output { display: block; margin-top: 16px; overflow-wrap: anywhere; }
`;

/** Signing in while the setup secret still waits to be used: it comes first. */
const FIRST_TIME = `
<form id="secret">
  <label for="s">Setup secret</label>
  <input id="s" type="password" autocomplete="off" required aria-describedby="secretHelp">
  <p id="secretHelp">The long password you chose at Cloudflare, or the one <code>npm run setup</code> showed you. It works once.</p>
  <button>Continue</button>
</form>
<div class="more">
  <p>You have a passkey for this site already?</p>
  <button id="signin" class="quiet">Sign in with your passkey</button>
</div>`;
/** Signing in once the secret has made its passkey: only the passkey opens the site, or another secret. */
const LATER = `
<button id="signin">Sign in with your passkey</button>
<div class="more">
  <p>Lost your passkey? The setup secret of this site was used already, so set a new one. In the Cloudflare dashboard, open Workers &amp; Pages, your site, Settings, Variables and Secrets, <code>SETUP_SECRET</code>. Give it a new password of ${MIN_SECRET} characters or more, then open this page again.</p>
</div>`;
const titleOf = (used: boolean) => (used ? "Admin" : "Set up your site");
/** An open page: a section each for signing in, for making the passkey and for the host who is in. setup.js shows the
 *  one that fits. used: the setup secret has made its passkey already. */
const body = (used: boolean) => `
<h1 id="title">${titleOf(used)}</h1>
<p id="msg" role="alert"></p>
<p id="wait">One moment… If this stays, load the page again.</p>
<section id="in" hidden>
  <p>For whoever runs this site. Friends join with an invitation instead.</p>
  ${used ? LATER : FIRST_TIME}
</section>
<section id="create" hidden>
  <p>Your passkey is your face, fingerprint or device PIN. It is what opens this page from now on, instead of any you made for it before.</p>
  <button id="make">Create your passkey</button>
</section>
<section id="home" hidden>
  <p id="first" hidden>Your passkey works. Now make your first trip. Each trip has a passkey of its own, so you are asked to create one more.</p>
  <ul id="trips"></ul>
  <a id="newTrip" class="go" href="/#new">New trip</a>
  <a class="all" href="/">Your trips</a>
  <a class="all" href="/#host">Admin: trips, log and access</a>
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
const closed = (why: string) => `
<h1>Setup is closed</h1>
<p>${why} It needs at least ${MIN_SECRET} characters: let your password manager make it, and keep it there.</p>
<p>Whoever runs this site sets it in the Cloudflare dashboard: Workers &amp; Pages, this site, Settings, Variables and Secrets, <code>SETUP_SECRET</code> (type: Secret). Or on a computer, in the folder of the code: <code>npx wrangler secret put SETUP_SECRET</code>. Then open this page again.</p>`;

/** What a chat shows for this address: nothing of the site's trips. */
const PREVIEW = { title: `${BRAND.name}: for the admin`, text: "For whoever runs this site." };
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** @param secret the install's setup secret, or "" @param used whether it has made its passkey */
export function page(req: Request, secret: string, used: boolean) {
  const isOpen = secret.length >= MIN_SECRET;
  const why = secret ? "The setup secret of this site is too short." : "This site has no setup secret yet.";
  const html = `<!doctype html>
<html lang="en">${head(req, { title: `${isOpen ? titleOf(used) : "Admin"} · ${BRAND.name}`, preview: PREVIEW, style: STYLE })}
<main>${LOGO}<div class="card">${isOpen ? body(used) : closed(why)}</div></main>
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
