// An assistant of the whole site, in one trip: a person like the trip's own assistants, so that the people of the trip see
// it, the history names it, and an owner can remove it. It has no address here: its calls come from the Registry
// (worker/mcp/site.js), which has checked its token. Synchronous, no I/O besides db.
import { fail } from "../../lib/schema.js";
import { isLangCode, ownName } from "../../lib/shared.js";
import { HOST } from "./access-log.js";
import { SITE_ASSISTANT, addPerson, assistantLastUsed, checkName, setAssistantLastUsed } from "./people.js";
import { lockedBecause } from "./db.js";
import { write } from "./store.js";
import { TOUCH_MS } from "../tokens.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {{id: string, name: string}} Connector the site's assistant, as the Registry knows it
 * @typedef {{assistant: Connector, brief?: string, travellers?: string[], languages?: string[]}} Start what create_trip
 *   puts into a new trip besides its settings
 */

/**
 * The person this assistant is here, made the first time it comes. A Failure when the trip's owner removed it, or signed
 * every assistant out, and when it was never here and the trip takes no changes now: then it can't be put among the
 * people, and nobody reads a trip unseen.
 * @param {DB} db @param {Connector} connector @param {number} now
 * @returns {{actor: Actor, isNew: boolean} | Failure}
 */
export function siteAssistant(db, connector, now) {
  const id = SITE_ASSISTANT + connector.id;
  const known = /** @type {any} */ (db.all("SELECT name, token_hash, revoked_at FROM people WHERE id = ?", id)[0]);
  if (known && (known.revoked_at || known.token_hash !== id))
    return fail("unauthorized", "the owner of this trip took your access to it away");
  const locked = known ? null : lockedBecause(db);
  if (locked)
    return fail(
      locked,
      "you were never in this trip, and it takes no new assistant while it is archived or being imported",
    );
  const person =
    known || addPerson(db, { by: HOST, now, id, name: freeName(db, connector.name), role: "assistant", tokenHash: id });
  if ("error" in person) return person;
  if ((assistantLastUsed(db, id) || 0) <= now - TOUCH_MS) setAssistantLastUsed(db, id, now);
  return { actor: { id, name: person.name, role: "assistant" }, isNew: !known };
}
/** Its name, or with a number when someone here has it already: "Claude 2". */
function freeName(db, name) {
  for (let n = 1; ; n++) {
    const free = n === 1 ? name : `${name.slice(0, 36)} ${n}`;
    const checked = checkName(db, free, { role: "assistant" });
    if (!("error" in checked) || checked.error !== "exists") return free;
  }
}

/**
 * Fill a trip that is being made: its brief, the people who travel, and the languages they read. Call it in the
 * transaction that makes the trip, once it has its settings and its owner.
 * @param {DB} db @param {Start} start @param {number} now
 * @returns {Failure | null}
 */
export function fillNewTrip(db, { assistant, brief, travellers = [], languages = [] }, now) {
  const here = siteAssistant(db, assistant, now);
  if ("error" in here) return here;
  const { actor } = here;
  for (const name of travellers) {
    const added = addPerson(db, { by: actor, now, name, role: "editor" });
    // (not its own code: "exists" would say that the trip is there already)
    if ("error" in added)
      return fail("invalid_argument", `travellers: "${String(name).slice(0, 60)}": ${added.message}`);
  }
  const wrong = addLanguages(db, actor, languages);
  if (wrong || !brief) return wrong;
  const written = write(db, {
    actor,
    col: "trip",
    id: "brief",
    mode: "set",
    body: /** @type {any} */ ({ text: brief }),
  });
  return "error" in written ? written : null;
}
/**
 * Give a new trip these languages. Without texts of its own: those that come with the app fill them.
 * @param {DB} db @param {Actor} actor @param {string[]} languages as otherLanguages() answers
 * @returns {Failure | null}
 */
export function addLanguages(db, actor, languages) {
  for (const code of languages) {
    const body = { name: ownName(code), strings: {} };
    const written = write(db, { actor, col: "i18n", id: code, mode: "set", body });
    if ("error" in written) return written;
  }
  return null;
}
/** The languages of a new trip as they are stored: each once, without English, which is built in. null: one is no code. */
export function otherLanguages(/** @type {unknown[]} */ codes) {
  return codes.every(isLangCode)
    ? [.../** @type {Set<string>} */ (new Set(codes))].filter((code) => code !== "en")
    : null;
}
