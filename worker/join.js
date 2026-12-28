// /join/<tripId>~<secret>: an invitation. Opening it shows a page and changes nothing, so a preview in a chat uses nothing
// up; the page's button uses the invitation and signs this device in. The page itself is made in join-page.js. Runs
// inside a trip's object. Contract: docs/CONTRACTS.md, "Invitations".
import { cookieName, fail } from "../lib/schema.js";
import { deviceSession } from "./auth.js";
import { readForm } from "./http.js";
import { COOKIES_BLOCKED, NAME_PROBLEMS, joinPage, keepsNoCookies, visitorLang } from "./join-page.js";
import { packCodes, packOf } from "./packs.js";
import { newToken, sameSite, secretFrom, setCookie, sha256 } from "./tokens.js";
import { getMeta } from "./trip/db.js";
import { liveInvite } from "./trip/invites.js";
import { OWNER_MS, addPerson, isHost, personOf } from "./trip/people.js";
import { announce, deviceName, isFull, logFull, mayHaveBeenIn, openSession, sessionOf } from "./trip/sessions.js";
/**
 * @typedef {import("../lib/schema.js").DB} DB
 * @typedef {import("../lib/schema.js").Ctx["broadcast"]} Broadcast
 * @typedef {import("./trip/invites.js").Invite} Invite
 * @typedef {import("./trip/people.js").Person} Person
 * @typedef {import("./trip/sessions.js").SignedIn} SignedIn
 * @typedef {{db: DB | null, tripId: string, secret: string, now: number, broadcast?: Broadcast, env?: any}} Trip
 *   db: null stands for a trip that doesn't exist, which answers like any link that doesn't work
 * @typedef {Trip & {req: Request, inviteHash: string}} Visit someone at the address of an invitation
 */

const MAX_FORM = 5000; // bytes

/**
 * Any request to the address of an invitation.
 * @param {Request} req @param {Trip} trip
 */
export async function join(req, trip) {
  if (!["GET", "HEAD", "POST"].includes(req.method))
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  /** @type {Visit} */ const visit = { ...trip, req, inviteHash: await sha256(trip.secret) };
  if (!visit.db) return deadLink(visit);
  if (req.method === "POST") return accept(visit);
  const invite = liveInvite(visit.db, visit.inviteHash, visit.now);
  const here = invite && (await deviceSession(visit.db, req, visit));
  return here && isInAlready(invite, here) ? toTrip(visit.tripId) : showInvitation(visit);
}
/**
 * The device is in the trip, and this invitation is nothing new for it: a group link, or the person's own. (Not for the
 * host, who only looks at the trip, nor for an owner who comes to make a new passkey.)
 * @param {Invite} invite @param {SignedIn} here
 */
const isInAlready = (invite, here) =>
  !isHost(here.person) && (invite.person_id ? invite.person_id === here.person.id && !invite.enroll : true);

/**
 * An archived trip takes nobody new, so its group link waits until the trip is active again. (An invitation for someone
 * who is among its people already goes on working: they may still look at it.)
 * @param {DB} db @param {Invite} invite
 */
const isClosedTo = (db, invite) => !invite.person_id && getMeta(db, "status") === "archived";

/**
 * The page with the button: when it is opened, when a chat makes a preview of it, and again when the browser keeps no
 * cookies. Changes nothing.
 * @param {Visit} visit @param {{problem?: string, typed?: unknown}} [o] what is wrong, and the name as it was sent
 */
function showInvitation(visit, o) {
  const invite = liveInvite(visit.db, visit.inviteHash, visit.now);
  if (!invite) return deadLink(visit);
  return isClosedTo(visit.db, invite) ? show(visit, "archived") : show(visit, "invite", { ...o, invite });
}

/**
 * The page's button was pressed: use the invitation and sign this device in, in one transaction, then go to the trip.
 *
 * Pressed twice, or sent again because the answer got lost, the form signs the same device in again: it holds a random
 * `once`, and the secret of the session is made of that and the invitation's.
 * @param {Visit} visit
 */
async function accept(visit) {
  const { req, db, tripId, secret, inviteHash, now } = visit;
  if (!sameSite(req)) return Response.json(fail("bad_origin"), { status: 403 });
  const form = await readForm(req, MAX_FORM);
  if (form === "too large") return Response.json(fail("too_large"), { status: 413 });
  const name = form?.get("name");
  if (keepsNoCookies(req, form)) return showInvitation(visit, { problem: COOKIES_BLOCKED, typed: name });
  const once = form?.get("once");
  const hasOnce = typeof once === "string" && /^[\w-]{32}$/.test(once);
  const here = await deviceSession(db, req, { tripId, now });
  const { token, hash: sessionHash } = await newToken(
    tripId,
    hasOnce ? await secretFrom(`${secret} ${once}`) : undefined,
  );

  const readyMade = await packCodes(visit.env);

  // From here nothing waits: the invitation is read again and used in one transaction.
  const lang = visitorLang(db, req, readyMade);
  const used = db.tx(() => useInvite(db, req, { inviteHash, sessionHash, here, name, lang, now }));
  switch (used.outcome) {
    case "dead":
      return deadLink(visit);
    case "full":
    case "archived":
      return show(visit, used.outcome);
    case "again":
      return show(visit, "invite", { invite: used.invite, problem: used.problem, typed: name });
    case "already":
      return toTrip(tripId);
  }
  if (used.ended) announce(visit.broadcast, used.ended);
  return toTrip(tripId, setCookie(cookieName(tripId), token));
}

/* ---------- the answers ---------- */
/**
 * A page, in the visitor's language. Nothing of the trip's, not even its languages, for a link that never existed.
 * @param {Visit} visit @param {"invite" | "full" | "archived" | "dead"} kind
 * @param {{invite?: Invite, known?: boolean, problem?: string, typed?: unknown}} [o] what joinPage() takes
 */
async function show({ req, db, env, tripId }, kind, { known = true, ...o } = {}) {
  const trip = known ? db : null;
  const lang = visitorLang(trip, req, await packCodes(env));
  return joinPage(req, trip, kind, { ...o, tripId, lang, ready: await packOf(env, lang) });
}
/**
 * The link doesn't work, or not any more. People open it in their chat again, as if it were the trip's address: on a
 * device that is in already, it is.
 * @param {Visit} visit
 */
async function deadLink(visit) {
  const { req, db, tripId, inviteHash, now } = visit;
  const invite = /** @type {any} */ (db?.all("SELECT person_id FROM invites WHERE token_hash = ?", inviteHash)[0]);
  const signedIn = invite && (await deviceSession(db, req, { tripId, now }));
  const isTheirs = signedIn && (!invite.person_id || invite.person_id === signedIn.person.id);
  return isTheirs ? toTrip(tripId) : show(visit, "dead", { known: !!invite });
}
/**
 * On to the trip, with the cookie of a new session if there is one.
 * @param {string} tripId @param {string} [cookie]
 */
const toTrip = (tripId, cookie) =>
  new Response(null, {
    status: 303,
    headers: { Location: `/t/${tripId}/`, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
  });

/* ---------- using it ---------- */
/**
 * Use the invitation and make the session. Call it in a transaction. What came of it:
 * - "in": this device is signed in. ended: the sessions that ended; not there when this very form was sent before.
 * - "already": the device was in, and nothing was used.
 * - "again": show the page with the button once more. problem: what is wrong with the name.
 * - "full": no more devices for this person. "archived": the trip takes nobody new now. "dead": the invitation doesn't work any more.
 * @param {DB} db @param {Request} req
 * @param {{inviteHash: string, sessionHash: string, here: SignedIn | null, name: unknown, lang: string, now: number}} o
 *   lang: the one the page spoke
 * @returns {{outcome: "in" | "already" | "again" | "full" | "archived" | "dead", ended?: string[], invite?: Invite, problem?: string}}
 */
function useInvite(db, req, { inviteHash, sessionHash, here, name, lang, now }) {
  const invite = liveInvite(db, inviteHash, now);
  const sessionOfThisForm = /** @type {any} */ (db.all("SELECT id FROM sessions WHERE token_hash = ?", sessionHash)[0]);
  // The form was sent before, and the device is signed in with it: the answer is the same again.
  if (sessionOfThisForm && sessionOf(db, sessionOfThisForm.id)) return { outcome: "in" };
  if (!invite) return { outcome: "dead" };
  // The form was sent before, and the device was signed out since: it takes a new form.
  if (sessionOfThisForm) return { outcome: "again", invite };
  const isForSomeone = !!invite.person_id;
  if (here && isInAlready(invite, here)) return { outcome: "already" };
  if (isClosedTo(db, invite)) return { outcome: "archived" };

  const person = isForSomeone
    ? personOf(db, invite.person_id)
    : addPerson(db, { by: { id: "", name: "" }, now, name, role: invite.role, lang, action: "joined" });
  if (!person) return { outcome: "dead" };
  if ("error" in person) {
    const problem = person.error === "exists" ? NAME_PROBLEMS.taken : NAME_PROBLEMS.bad;
    return { outcome: "again", invite, problem };
  }
  // An owner's invitation is there for phones that were lost, so it is not stopped by the number of devices: the others
  // end when the new passkey is made.
  const device = deviceName(req.headers.get("User-Agent"));
  const replaced = here?.person.id === person.id ? here : null;
  if (isForSomeone && !invite.enroll && isFull(db, person, replaced)) {
    logFull(db, { person, device, now });
    return { outcome: "full" };
  }
  takeLanguage(db, person, lang, now);
  db.run("UPDATE invites SET uses = uses + 1 WHERE id = ?", invite.id);
  if (invite.enroll && person.owner_until)
    db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(person.owner_until, now + OWNER_MS), person.id);
  const ended = openSession(db, { person, hash: sessionHash, device, here, now, enroll: invite.enroll });
  return { outcome: "in", ended };
}
/**
 * The page of the invitation spoke the browser's language, so the trip does too when someone comes in for the first time,
 * unless the owner chose another one for them than English. Later the choice is theirs.
 * @param {DB} db @param {Person} person @param {string} lang the page's @param {number} now
 */
function takeLanguage(db, person, lang, now) {
  if (person.lang !== "en" || lang === "en" || mayHaveBeenIn(db, person, now)) return;
  db.run("UPDATE people SET lang = ? WHERE id = ?", lang, person.id);
}
