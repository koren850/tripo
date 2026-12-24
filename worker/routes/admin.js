// For the trip's owner: numbers, the interface's languages, and signing everyone out.
//   GET  admin/strings?lang=<code> → {lang, name, strings}   (every English text of the interface: /i18n-keys.json, a file)
//   POST admin/strings {lang, name?, strings} → merged in ("" removes a text); a new language needs its name
//   POST admin/lockdown {assistants?} → {ok, signedOut}      every device but this one, every invitation; asks for the passkey
//   POST admin/free-space → {ok, freed, bytes}      deleted places and old versions go for good; asks for the passkey
//   GET  stats
import { LIMITS, fail } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { getMeta } from "../trip/db.js";
import { signOutEveryone } from "../trip/people.js";
import { freeSpace } from "../trip/space.js";
import { read, write } from "../trip/store.js";
import { callerNow, opId, readJson, refuse, result } from "./doc.js";
import { answer, ownerRoute } from "./people.js";
/** @typedef {import("../../lib/schema.js").Handler} Handler */

const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const isOther = (lang) => isLangCode(lang) && lang !== "en";

/** @type {Handler} */
function getStrings(req, { db, actor }) {
  if (actor.role !== "owner") return refuse("owner_only");
  const lang = new URL(req.url).searchParams.get("lang");
  if (!isOther(lang)) return refuse("invalid_argument", "lang: a language code other than en, e.g. de or pt-BR");
  const d = /** @type {any} */ (read(db, "i18n", lang)?.data);
  return answer({ lang, name: d?.name || null, strings: d?.strings || {} });
}

/** @type {Handler} */
async function postStrings(req, ctx) {
  if (ctx.actor.role !== "owner") return refuse("owner_only");
  const op = opId(req);
  if (op.error) return op.error;
  const { body: b, error } = await readJson(req);
  if (error) return error;
  if (!isOther(b.lang)) return refuse("invalid_argument", "lang: a language code other than en, e.g. de or pt-BR");
  if (b.strings !== undefined && !plain(b.strings))
    return refuse("invalid_argument", "strings: {English text: translation}");
  // From here on nothing waits, so two people translating at once both keep their texts.
  const { actor, error: gone } = callerNow(ctx); // no longer an owner: the store refuses
  if (gone) return gone;
  const now = /** @type {any} */ (read(ctx.db, "i18n", b.lang)?.data);
  const name = (typeof b.name === "string" && b.name.trim()) || now?.name;
  if (!name) return refuse("invalid_argument", "a new language needs its name (in that language)");
  const strings = new Map(Object.entries(now?.strings || {}));
  for (const [en, text] of Object.entries(b.strings || {}))
    if (text === "") strings.delete(en);
    else strings.set(en, text);
  return result(
    { ...ctx, actor },
    "i18n",
    b.lang,
    write(ctx.db, {
      actor,
      col: "i18n",
      id: b.lang,
      mode: "set",
      body: { name, strings: Object.fromEntries(strings) },
      opId: op.opId,
    }),
  );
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

const clean = ownerRoute({
  fresh: true,
  change: ({ db, actor, now }) =>
    getMeta(db, "status") !== "active" || getMeta(db, "importing")
      ? fail("read_only")
      : freeSpace(db, { by: actor, now }),
}); // (asked again: an import may have begun while the request was read)

/** Per person (devices, last active, changes), places, changes per day (two weeks), storage. @type {Handler} */
function stats(_req, { db, actor, now }) {
  if (actor.role !== "owner") return refuse("owner_only");
  const one = (sql) => db.all(sql)[0];
  const is = (field) => `COALESCE(SUM(json_extract(data, '$.${field}') = 1), 0)`;
  return answer({
    people: db.all(`SELECT p.id, p.name, p.role, p.max_devices, COUNT(s.id) devices, MAX(s.last_seen) last_active
      FROM people p LEFT JOIN sessions s ON s.person_id = p.id AND s.revoked_at IS NULL WHERE p.revoked_at IS NULL GROUP BY p.id ORDER BY p.created_at, p.id`),
    edits:
      db.all(`SELECT who_id, who, COUNT(*) changes, SUM(action = 'create') added, SUM(action = 'delete') deleted, MAX(at) last
      FROM activity WHERE col IN ('places', 'trip', 'i18n') AND action != 'import' GROUP BY COALESCE(who_id, who) ORDER BY changes DESC`),
    places: one(`SELECT COUNT(*) total, ${is("done")} done, ${is("must")} must, ${is("booked")} booked,
      COALESCE(SUM(json_extract(data, '$.book') = 1 AND COALESCE(json_extract(data, '$.booked'), 0) != 1), 0) to_book,
      COALESCE(SUM(json_extract(data, '$.by') IN ('assistant', 'claude')), 0) assistant, COUNT(json_extract(data, '$.img')) photos
      FROM docs WHERE col = 'places' AND deleted = 0 AND COALESCE(json_extract(data, '$.cat'), '') != 'stay'`),
    cats: db.all(`SELECT json_extract(data, '$.cat') cat, COUNT(*) n, ${is("done")} done
      FROM docs WHERE col = 'places' AND deleted = 0 GROUP BY cat ORDER BY n DESC`),
    days: db.all(
      `SELECT date(at / 1000, 'unixepoch') day, SUM(col != 'people') changes, SUM(action = 'signin') signins, SUM(action = 'blocked') blocked
      FROM activity WHERE at > ? AND action != 'import' GROUP BY day ORDER BY day`,
      now - 14 * 86_400_000,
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
  "POST admin/free-space": clean,
};
