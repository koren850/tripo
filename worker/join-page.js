// The page of an invitation, /join/<tripId>~<secret>: made here, not in the app, because it has to work on a phone that has
// nothing yet, in the visitor's language. What pressing its button does: accept() in worker/join.js.
// joinPage(), at the end, puts it together.
import { BRAND } from "../lib/brand.js";
import { acceptedLangs, bestLang, isLangCode, isRtl } from "../lib/shared.js";
import { HEAD, STYLE, TRIPO } from "./look.js";
import { randomText, readCookie } from "./tokens.js";
import { personOf } from "./trip/people.js";
/** @typedef {import("../lib/schema.js").DB} DB @typedef {import("./trip/invites.js").Invite} Invite */

/** The texts of the page, for the list of what to translate (scripts/build/i18n-keys.ts reads such lists). */
export const SERVER_KEYS = [
  "Join the trip",
  "You’re invited, {name}",
  "You’re invited to a trip",
  "This signs in this device. The link works once.",
  "Your name",
  "The others on the trip will see it.",
  "Someone on the trip already has this name. Add a letter or a last name.",
  "Use 1 to 40 letters or numbers.",
  "This link doesn’t work any more",
  "An invitation works once and only for some days. If you already use the trip on another device, open it there and choose ⋯ → People → Show a code. Otherwise ask the trip’s owner for a new invitation.",
  "Your trips",
  "You’re signed in on as many devices as allowed",
  "Sign out a device you no longer use, or ask the trip’s owner to allow one more. Then open this link again: it still works.",
  "This browser doesn’t keep the sign-in. Allow cookies for this site, or open the link in another browser. The link still works.",
  "Whoever runs this site can open this trip too.",
];
const [
  JOIN,
  HELLO,
  INVITED,
  ONCE,
  YOUR_NAME,
  SEEN,
  TAKEN,
  BAD_NAME,
  DEAD,
  DEAD_HOW,
  TRIPS,
  FULL,
  FULL_HOW,
  COOKIES_BLOCKED,
  HOST_SEES,
] = SERVER_KEYS;
/** What can be wrong with the name that was typed. */
export const NAME_PROBLEMS = { taken: TAKEN, bad: BAD_NAME };
/** What is wrong when the browser keeps no cookies. */
export { COOKIES_BLOCKED };

/* A browser that keeps no cookies would use up the invitation and still not be signed in. So the page with the button
   sets a small cookie, and its form has a field that says so: a form that comes with the field but without the cookie
   comes from such a browser. */
const TEST_COOKIE = "__Secure-tm_test";
const TEST_FIELD = "cookies";
/** The Set-Cookie of the page with the button. A day, in seconds: long enough for a tab that is left open. */
const SET_TEST_COOKIE = `${TEST_COOKIE}=1; Max-Age=86400; Path=/join; Secure; HttpOnly; SameSite=Lax`;
/**
 * Whether this form was sent by a browser that didn't keep the page's cookie. A form without the field (from a script,
 * or a page of an older version) says nothing about it.
 * @param {Request} req @param {FormData | null} form
 */
export const keepsNoCookies = (req, form) => !!form?.get(TEST_FIELD) && !readCookie(req, TEST_COOKIE);

/** The languages a server-made page can speak: English and the trip's own. */
const tripLangs = (db) => [
  "en",
  ...db
    .all("SELECT id FROM docs WHERE col = 'i18n' AND deleted = 0")
    .map((row) => /** @type {string} */ (row.id))
    .filter((lang) => isLangCode(lang) && lang !== "en"),
];
/**
 * The best of them for this visitor.
 * @param {DB} db @param {Request} req
 */
export function visitorLang(db, req) {
  const header = req.headers.get("Accept-Language") || "";
  return acceptedLangs(header).length ? bestLang(header, tripLangs(db)) : "en";
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** What a document of the trip holds, {} when there is none. */
const docData = (db, col, id) =>
  JSON.parse(
    /** @type {any} */ (db.all("SELECT data FROM docs WHERE col = ? AND id = ? AND deleted = 0", col, id)[0])?.data ||
      "{}",
  );

/** Texts in a language, ready for HTML: t(English, {name: value}). First the trip's own words, then the app's ready-made. */
function translator(db, lang, ready) {
  const own = lang === "en" ? {} : docData(db, "i18n", lang).strings || {};
  return (english, values = {}) => {
    const text = (Object.hasOwn(own, english) && own[english]) || ready[english] || english;
    return escapeHtml(text).replace(/\{(\w+)\}/g, (placeholder, key) =>
      key in values ? escapeHtml(values[key]) : placeholder,
    );
  };
}

/** The page with the button. problem: one of NAME_PROBLEMS, or COOKIES_BLOCKED; typed: the name as it was sent. */
function inviteBody(db, lang, t, { invite, problem, typed }) {
  const config = docData(db, "trip", "config");
  const local = config.local?.[lang];
  const title = local?.title || config.title || local?.city || config.city;
  const person = invite.person_id && personOf(db, invite.person_id);
  const wrongName = problem === COOKIES_BLOCKED ? undefined : problem;
  const nameField = `<label for="name">${t(YOUR_NAME)}</label>
<input id="name" name="name" required maxlength="40" autocomplete="given-name" autofocus aria-describedby="hint" value="${escapeHtml(typeof typed === "string" ? typed.slice(0, 80) : "")}"${wrongName ? ' aria-invalid="true"' : ""}>
<p id="hint"${wrongName ? ' class="bad" role="alert"' : ""}>${t(wrongName || SEEN)}</p>`;
  return [
    `<h1>${person ? t(HELLO, { name: person.name }) : t(INVITED)}</h1>`,
    `<p>${title ? `<strong>${escapeHtml(title)}</strong><br>` : ""}${person ? t(ONCE) : ""}</p>`,
    problem === COOKIES_BLOCKED ? `<p class="bad" role="alert">${t(COOKIES_BLOCKED)}</p>` : "",
    `<form method="post"><input type="hidden" name="once" value="${randomText()}">`,
    `<input type="hidden" name="${TEST_FIELD}" value="1">`,
    person ? "" : nameField,
    `<button>${t(JOIN)}</button></form>`,
    `<p style="margin:16px 0 0;font-size:14px;text-align:center">${t(HOST_SEES)}</p>`,
  ].join("");
}

/**
 * kind: "invite" (with the button), "full" or "dead". A dead link says the same whatever the reason; only one that was
 * once real (known) speaks the trip's languages, so an address tells nobody whether a trip exists.
 * @param {Request} req @param {DB | null} db @param {"invite" | "full" | "dead"} kind
 * @param {{invite?: Invite, known?: boolean, problem?: string, typed?: unknown}} [o]
 * @param {Record<string, string>} [ready] the app's ready-made texts in the visitor's language
 */
export function joinPage(req, db, kind, { invite, known = true, problem, typed } = {}, ready = {}) {
  const lang = db && known ? visitorLang(db, req) : "en";
  const t = translator(db, lang, ready);
  const bodies = {
    invite: () => inviteBody(db, lang, t, { invite, problem, typed }),
    full: () => `<h1>${t(FULL)}</h1><p>${t(FULL_HOW)}</p>`,
    // (the same link for everyone: it says nothing about any trip)
    dead: () => `<h1>${t(DEAD)}</h1><p>${t(DEAD_HOW)}</p><p style="text-align:center"><a href="/">${t(TRIPS)}</a></p>`,
  };
  const statuses = { invite: problem ? 400 : 200, full: 403, dead: 404 };
  const title = escapeHtml(BRAND.name);
  const html = `<!doctype html><html lang="${lang}"${isRtl(lang) ? ' dir="rtl"' : ""}>${HEAD}<title>${title}</title><style>${STYLE}h1,h1+p{text-align:center}</style><main>${TRIPO}<div class="card">${bodies[kind]()}</div></main></html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    status: statuses[kind],
    // same-origin: the address holds the invitation, so no other site may get it, while the form still says where it comes from
    headers: {
      "content-type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "X-Robots-Tag": "noindex",
      ...(kind === "invite" && req.method !== "HEAD" ? { "Set-Cookie": SET_TEST_COOKIE } : {}),
    },
  });
}
