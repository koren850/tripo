// For the trip's owner: numbers, the interface's languages, and signing everyone out.
//   GET  admin/strings?lang=<code> → {lang, name, strings}   (every English text of the interface: /i18n-keys.json, a file)
//   POST admin/strings {lang, name?, strings} → merged in ("" removes a text); a new language needs its name
//   POST admin/lockdown {assistants?} → {ok, signedOut}      every device but this one, every invitation; asks for the passkey
//   POST admin/free-space → {ok, freed, bytes}      deleted places and old versions go for good; asks for the passkey
//   GET  stats
import { LIMITS, fail } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { DAY_MS, isObject } from "../../lib/util.js";
import { answer, answerWrite, callerNow, ownerRoute, readJson, readOpId, refuse } from "../http.js";
import { getMeta } from "../trip/db.js";
import { signOutEveryone } from "../trip/people.js";
import { freeSpace } from "../trip/space.js";
import { read, write } from "../trip/store.js";
/** @typedef {import("../../lib/schema.js").Handler} Handler */

/** A language the trip can translate the interface into: any but English, which is built in. */
const isOtherLang = (lang) => isLangCode(lang) && lang !== "en";

/** @type {Handler} */
function getStrings(req, { db, actor }) {
  if (actor.role !== "owner") return refuse("owner_only");
  const lang = new URL(req.url).searchParams.get("lang");
  if (!isOtherLang(lang)) return refuse("invalid_argument", "lang: a language code other than en, e.g. de or pt-BR");
  const saved = /** @type {any} */ (read(db, "i18n", lang)?.data);
  return answer({ lang, name: saved?.name || null, strings: saved?.strings || {} });
}

/** @type {Handler} */
async function postStrings(req, ctx) {
  if (ctx.actor.role !== "owner") return refuse("owner_only");
  const { opId, error: badOpId } = readOpId(req);
  if (badOpId) return badOpId;
  const { body: sent, error } = await readJson(req);
  if (error) return error;
  const { lang } = sent;
  if (!isOtherLang(lang)) return refuse("invalid_argument", "lang: a language code other than en, e.g. de or pt-BR");
  if (sent.strings !== undefined && !isObject(sent.strings))
    return refuse("invalid_argument", "strings: {English text: translation}");
  // From here on nothing waits, so two people translating at once both keep their texts.
  const { actor, error: signedOut } = callerNow(ctx); // no longer an owner: the store refuses
  if (signedOut) return signedOut;
  const saved = /** @type {any} */ (read(ctx.db, "i18n", lang)?.data);
  const name = (typeof sent.name === "string" && sent.name.trim()) || saved?.name;
  if (!name) return refuse("invalid_argument", "a new language needs its name (in that language)");
  const strings = new Map(Object.entries(saved?.strings || {}));
  for (const [english, translation] of Object.entries(sent.strings || {}))
    if (translation === "") strings.delete(english);
    else strings.set(english, translation);
  const body = { name, strings: Object.fromEntries(strings) };
  const written = write(ctx.db, { actor, col: "i18n", id: lang, mode: "set", body, opId });
  return answerWrite({ ...ctx, actor }, "i18n", lang, written);
}

const lockdown = ownerRoute({
  fresh: true,
  change({ db, actor, now }, { body }) {
    const { sids } = signOutEveryone(db, {
      by: actor,
      now,
      except: actor.sessionId,
      assistants: body.assistants === true,
    });
    return { ok: true, signedOut: sids.length, sids };
  },
});

const makeRoom = ownerRoute({
  fresh: true,
  change({ db, actor, now }) {
    // asked again: an import may have begun while the request was read
    if (getMeta(db, "status") !== "active" || getMeta(db, "importing")) return fail("read_only");
    return freeSpace(db, { by: actor, now });
  },
});

/** Per person (devices, last active, changes), places, changes per day (two weeks), storage. @type {Handler} */
function stats(_req, { db, actor, now }) {
  if (actor.role !== "owner") return refuse("owner_only");
  const one = (sql) => db.all(sql)[0];
  /** How many places have this field on. */
  const countOf = (field) => `COALESCE(SUM(json_extract(data, '$.${field}') = 1), 0)`;
  return answer({
    people: db.all(
      `SELECT p.id, p.name, p.role, p.max_devices, COUNT(s.id) devices, MAX(s.last_seen) last_active
       FROM people p LEFT JOIN sessions s ON s.person_id = p.id AND s.revoked_at IS NULL
       WHERE p.revoked_at IS NULL
       GROUP BY p.id ORDER BY p.created_at, p.id`,
    ),
    edits: db.all(
      `SELECT who_id, who, COUNT(*) changes, SUM(action = 'create') added, SUM(action = 'delete') deleted, MAX(at) last
       FROM activity
       WHERE col IN ('places', 'trip', 'i18n') AND action != 'import'
       GROUP BY COALESCE(who_id, who) ORDER BY changes DESC`,
    ),
    places: one(
      `SELECT COUNT(*) total, ${countOf("done")} done, ${countOf("must")} must, ${countOf("booked")} booked,
         COALESCE(SUM(json_extract(data, '$.book') = 1 AND COALESCE(json_extract(data, '$.booked'), 0) != 1), 0) to_book,
         COALESCE(SUM(json_extract(data, '$.by') IN ('assistant', 'claude')), 0) assistant,
         COUNT(json_extract(data, '$.img')) photos
       FROM docs
       WHERE col = 'places' AND deleted = 0 AND COALESCE(json_extract(data, '$.cat'), '') != 'stay'`,
    ),
    cats: db.all(
      `SELECT json_extract(data, '$.cat') cat, COUNT(*) n, ${countOf("done")} done
       FROM docs WHERE col = 'places' AND deleted = 0
       GROUP BY cat ORDER BY n DESC`,
    ),
    days: db.all(
      `SELECT date(at / 1000, 'unixepoch') day, SUM(col != 'people') changes,
         SUM(action = 'signin') signins, SUM(action = 'blocked') blocked
       FROM activity WHERE at > ? AND action != 'import'
       GROUP BY day ORDER BY day`,
      now - 14 * DAY_MS,
    ),
    photos: Number(one("SELECT COUNT(*) n FROM blobs WHERE id NOT LIKE '%-s'").n),
    bytes: Number(getMeta(db, "bytes") || 0),
    limit: LIMITS.tripBytes,
    importing: !!getMeta(db, "importing"),
  });
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "GET stats": stats,
  "GET admin/strings": getStrings,
  "POST admin/strings": postStrings,
  "POST admin/lockdown": lockdown,
  "POST admin/free-space": makeRoom,
};
