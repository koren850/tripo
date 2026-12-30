// The page of an invitation, /join/<tripId>~<secret>: made here, not in the app, because it has to work on a phone that has
// nothing yet, in the visitor's language. What pressing its button does: accept() in worker/join.ts.
// joinPage(), at the end, puts it together.
import type { DB } from "../lib/schema.ts";
import { BRAND } from "../lib/brand.ts";
import { acceptedLangs, bestLang, isLangCode, isRtl } from "../lib/shared.ts";
import { LOGO, STYLE, head } from "./look.ts";
import { SCENE_STYLE, colorOf, scene } from "./scene.ts";
import { randomText, readCookie } from "./tokens.ts";
import { type Invite, inviterOf } from "./trip/invites.ts";
import { type Person, personOf } from "./trip/people.ts";

/** The texts of the page, for the list of what to translate (scripts/build/i18n-keys.ts reads such lists). */
export const SERVER_KEYS = [
  "Join the trip",
  "You’re invited, {name}",
  "You’re invited to a trip",
  "{name}, {inviter} invited you",
  "{inviter} invited you",
  "You’re invited to a trip map",
  "One shared map for the whole trip.",
  "No account needed.",
  "This signs in this device. The link works once.",
  "Your name",
  "The others on the trip will see it.",
  "Someone on the trip already has this name. Add a letter or a last name.",
  "Is that you?",
  "Use 1 to 40 letters or numbers.",
  "This link doesn’t work any more",
  "An invitation works once and only for some days. Ask the trip’s owner for a new one.",
  "Does the trip open on another device of yours? There, choose ⋯ → People → Show a code, and type it here.",
  "Enter a code",
  "To the front page",
  "You’re signed in on as many devices as allowed",
  "Sign out a device you no longer use, or ask the trip’s owner to allow one more. Then open this link again: it still works.",
  "This browser doesn’t keep the sign-in. Allow cookies for this site, or open the link in another browser. The link still works.",
  "Private: only invited people can open this trip, and the person who runs this website. Whoever invited you can tell you who that is.",
  "“{title}” is archived",
  "Nobody new can join it now. Ask the trip’s owner to make it active again, then open this link once more.",
];
const [
  JOIN,
  HELLO,
  INVITED,
  HELLO_FROM,
  INVITED_FROM,
  PREVIEW,
  WHAT,
  NO_ACCOUNT,
  ONCE,
  YOUR_NAME,
  SEEN,
  TAKEN,
  IS_YOU,
  BAD_NAME,
  DEAD,
  DEAD_HOW,
  CODE_HOW,
  CODE,
  FRONT,
  FULL,
  FULL_HOW,
  COOKIES_BLOCKED,
  HOST_SEES,
  ARCHIVED,
  ARCHIVED_HOW,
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
 */
export const keepsNoCookies = (req: Request, form: FormData | null) =>
  !!form?.get(TEST_FIELD) && !readCookie(req, TEST_COOKIE);

/** The languages of a trip: English and its own. */
const tripLangs = (db: DB) => [
  "en",
  ...db
    .all("SELECT id FROM docs WHERE col = 'i18n' AND deleted = 0")
    .map((row) => row.id as string)
    .filter((lang: unknown) => isLangCode(lang) && lang !== "en"),
];
/**
 * The best language for this visitor: one of the trip's, or one that comes with the app.
 * @param db null: nothing of a trip counts @param readyMade the app's codes
 */
export const visitorLang = (db: DB | null, req: Request, readyMade: string[]) =>
  bestLang(req.headers.get("Accept-Language"), [...(db ? tripLangs(db) : ["en"]), ...readyMade]);

const escapeHtml = (text: unknown) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** What a document of the trip holds, {} when there is none. */
const docData = (db: DB, col: string, id: string) =>
  JSON.parse(
    (db.all("SELECT data FROM docs WHERE col = ? AND id = ? AND deleted = 0", col, id)[0] as any)?.data || "{}",
  );

/** t: a text in the language of the page, ready for HTML. */
type Translate = (english: string, values?: Record<string, unknown>) => string;
/** Texts in a language, ready for HTML: t(English, {name: value}). First the trip's own words, then the app's
 *  ready-made. */
function translator(db: DB | null, lang: string, ready: Record<string, string>): Translate {
  const own = lang === "en" || !db ? {} : docData(db, "i18n", lang).strings || {};
  return (english, values = {}) => {
    const text = (Object.hasOwn(own, english) && own[english]) || ready[english] || english;
    return escapeHtml(text).replace(/\{(\w+)\}/g, (placeholder, key) =>
      key in values ? escapeHtml(values[key]) : placeholder,
    );
  };
}

/** The page's language with the region of this visitor's: "25–30 December" for a British browser, "December 25 – 30"
 *  for an American one. Always with the digits 0-9, as in the app. */
function localeOf(req: Request, lang: string) {
  const isIts = (tag: string) => tag.startsWith(`${lang}-`) && isLangCode(tag);
  return `${acceptedLangs(req.headers.get("Accept-Language")).find(isIts) || lang}-u-nu-latn`;
}
/** "10–15 April 2027", as on the home screen (web/src/ui/home/when.ts). "" when there are none. */
function dates({ start, end }: { start?: string; end?: string }, locale: string) {
  const [first, last] = [start, end].map((day) => (/^\d{4}-\d\d-\d\d$/.test(day!) ? Date.parse(day!) : NaN));
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (last > first) return format.formatRange(first, last);
  const day = first || last;
  return day ? format.format(day) : "";
}

/** The trip's settings, and what it is called in this language: its title, else its place. */
function namesOf(db: DB, lang: string) {
  const config = docData(db, "trip", "config");
  const local = config.local?.[lang];
  const city = local?.city || config.city;
  return { config, city, title: local?.title || config.title || city };
}

/** The page with the button. problem: one of NAME_PROBLEMS, or COOKIES_BLOCKED; typed: the name as it was sent. */
function inviteBody(
  db: DB,
  lang: string,
  t: Translate,
  {
    locale,
    invite,
    problem,
    typed,
    tripId,
  }: { locale: string; invite: Invite; problem?: string; typed?: unknown; tripId: string },
) {
  const { config, city, title } = namesOf(db, lang);
  // (a name in other letters must not turn the words around it)
  const facts = [city !== title && city, dates(config, locale)].filter(Boolean);
  const person = invite.person_id && personOf(db, invite.person_id);
  const inviter = inviterOf(db, invite)?.name;
  const hello = t(person ? (inviter ? HELLO_FROM : HELLO) : inviter ? INVITED_FROM : INVITED, {
    name: (person as Person | null)?.name,
    inviter,
  });
  const wrongName = problem === COOKIES_BLOCKED ? undefined : problem;
  // (someone's second phone: a new name would make two people of them)
  const isYou = `<p class="isyou"><b>${t(IS_YOU)}</b> ${t(CODE_HOW)} <a href="/#join">${t(CODE)}</a></p>`;
  const nameField = `<label for="name">${t(YOUR_NAME)}</label>
<input id="name" name="name" required maxlength="40" autocomplete="given-name"${wrongName ? " autofocus" : ""} aria-describedby="hint" value="${escapeHtml(typeof typed === "string" ? typed.slice(0, 80) : "")}"${wrongName ? ' aria-invalid="true"' : ""}>
<p id="hint"${wrongName ? ' class="bad" role="alert"' : ""}>${t(wrongName || SEEN)}</p>${problem === TAKEN ? isYou : ""}`;
  return [
    `<div class="picture">${scene(config.preset, colorOf(tripId, config.color))}</div>`,
    title ? `<p class="hello">${hello}</p><h1 dir="auto">${escapeHtml(title)}</h1>` : `<h1>${hello}</h1>`,
    facts.length ? `<p class="facts">${facts.map((fact) => `<bdi>${escapeHtml(fact)}</bdi>`).join(", ")}</p>` : "",
    `<p class="what"><span>${t(WHAT)}</span> <span>${t(NO_ACCOUNT)}</span></p>`,
    problem === COOKIES_BLOCKED ? `<p class="bad" role="alert">${t(COOKIES_BLOCKED)}</p>` : "",
    `<form method="post"><input type="hidden" name="once" value="${randomText()}">`,
    `<input type="hidden" name="${TEST_FIELD}" value="1">`,
    person ? "" : nameField,
    `<button>${t(JOIN)}</button></form>`,
    `<p class="once">${t(HOST_SEES)}</p>`,
    person ? `<p class="once">${t(ONCE)}</p>` : "",
  ].join("");
}

const PAGE_STYLE = `${STYLE}${SCENE_STYLE}
.card { text-align: center; }
.picture { height: 8.5rem; margin: -24px -20px 20px; }
.hello { margin: 0 0 4px; color: var(--accent); font-weight: 600; }
.hello + h1 { font-size: 1.75rem; line-height: 1.15; }
.facts { margin: 0 0 8px; color: var(--ink); font-weight: 500; }
/* (a line ends between two facts or sentences first) */
.facts bdi, .what span { display: inline-block; text-wrap: balance; }
form { margin-top: 20px; }
.isyou b { color: var(--ink); }
.isyou a { font-weight: 600; white-space: nowrap; }
form label, form p { text-align: start; }
.once { margin: 12px 0 0; font-size: 0.875rem; }
.card > :last-child { margin-bottom: 0; }
`;
/** Whether a language is written in Latin letters, the only ones of the font for headings. */
function isLatin(lang: string) {
  try {
    return new Intl.Locale(lang).maximize().script === "Latn";
  } catch {
    return false;
  }
}

/**
 * kind: "invite" (with the button), "full", "archived" (a group link brings nobody in then) or "dead". A dead link says
 * the same whatever the reason; only one that was once real gets the trip (db), and with it the trip's own languages
 * and words, so an address tells nobody whether a trip exists.
 * @param o lang: the visitor's language (visitorLang); ready: the app's ready-made texts in it
 */
export function joinPage(
  req: Request,
  db: DB | null,
  kind: "invite" | "full" | "archived" | "dead",
  {
    tripId,
    lang,
    ready,
    invite,
    problem,
    typed,
  }: {
    tripId: string;
    lang: string;
    ready: Record<string, string>;
    invite?: Invite;
    problem?: string;
    typed?: unknown;
  },
) {
  const t = translator(db, lang, ready);
  const bodies = {
    invite: () => inviteBody(db!, lang, t, { locale: localeOf(req, lang), invite: invite!, problem, typed, tripId }),
    full: () => `<h1>${t(FULL)}</h1><p>${t(FULL_HOW)}</p>`,
    archived: () =>
      [
        `<h1>${t(ARCHIVED, { title: namesOf(db!, lang).title || BRAND.name })}</h1><p>${t(ARCHIVED_HOW)}</p>`,
        `<p>${t(CODE_HOW)}</p><a class="go" href="/#join">${t(CODE)}</a>`,
      ].join(""),
    // (the same link for everyone: it says nothing about any trip)
    dead: () =>
      [
        `<h1>${t(DEAD)}</h1><p>${t(DEAD_HOW)}</p><p>${t(CODE_HOW)}</p>`,
        `<a class="go" href="/#join">${t(CODE)}</a><a class="all" href="/">${t(FRONT)}</a>`,
      ].join(""),
  };
  const statuses = { invite: problem ? 400 : 200, full: 403, archived: 403, dead: 404 };
  const title = kind === "invite" ? `${t(PREVIEW)} · ${BRAND.name}` : BRAND.name;
  const top = head(req, { title, preview: { title: t(PREVIEW), text: t(WHAT) }, style: PAGE_STYLE });
  const html = `<!doctype html><html lang="${lang}"${isRtl(lang) ? ' dir="rtl"' : ""}${isLatin(lang) ? "" : ' data-script="other"'}>${top}<main>${LOGO}<div class="card">${bodies[kind]()}</div></main></html>`;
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
