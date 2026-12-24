// GET docs?since=<seq>&epoch=<epoch>&lang=<code> → the documents changed after that number (deletions included), and who
// is asking. Without the trip's own epoch (a new phone, or a trip that was imported again) since is ignored: everything.
// Translations are trimmed to &lang, and of the app dictionaries (i18n/<code>) only that one and the person's own come
// whole (the others as their name), so a phone only downloads its own language.
import { isLangCode } from "../../lib/shared.js";
import { getMeta } from "../trip/db.js";
import { passkeyNeed } from "../trip/people.js";
import { read } from "../trip/store.js";
import { answer } from "./people.js";

const number = (v) => (/^\d{1,15}$/.test(v || "") ? Number(v) : 0);

/** @type {import("../../lib/schema.js").Handler} */
function docs(req, { db, actor, now }) {
  const q = new URL(req.url).searchParams;
  const lang = q.get("lang");
  const epoch = getMeta(db, "epoch");
  const since = q.get("epoch") === epoch ? number(q.get("since")) : 0;
  // One synchronous run: nothing can be written between these reads, so seq never runs ahead of the documents.
  const rows = /** @type {any[]} */ (
    db.all("SELECT col, id, data, version, seq, deleted FROM docs WHERE seq > ? ORDER BY seq", since)
  );
  const saved = /** @type {any} */ (db.all("SELECT lang FROM people WHERE id = ?", actor.id)[0])?.lang;
  const roster = db.all(
    "SELECT id, name FROM people WHERE revoked_at IS NULL AND role != 'assistant' ORDER BY created_at, id",
  );
  const own = saved && read(db, "i18n", saved) ? saved : "en"; // a language the trip no longer has → English
  const data = (r) => {
    const d = JSON.parse(r.data);
    if (r.col === "i18n") return r.id === lang || r.id === own ? d : { name: d.name };
    if (!d.tr || !isLangCode(lang)) return d;
    const { tr, ...rest } = d;
    return tr[lang] ? { ...rest, tr: { [lang]: tr[lang] } } : rest;
  };
  const passkey = passkeyNeed(db, actor, now);
  const assistant =
    db.all("SELECT 1 FROM people WHERE role = 'assistant' AND token_hash IS NOT NULL AND revoked_at IS NULL LIMIT 1")
      .length > 0; // the app speaks of assistants only when one can read along
  return answer({
    epoch,
    seq: Number(getMeta(db, "seq")) || 0,
    me: { id: actor.id, name: actor.name, role: actor.role, ...(passkey ? { passkey } : {}) },
    roster,
    ...(assistant ? { assistant } : {}),
    lang: own,
    status: getMeta(db, "status"),
    ...(getMeta(db, "importing") ? { importing: true } : {}),
    docs: rows.map((r) => {
      const d = r.deleted ? null : data(r);
      const gone = !d || (r.col === "meet" && d.until <= now); // an expired pin is not sent any more
      return { col: r.col, id: r.id, version: r.version, seq: r.seq, deleted: gone, data: gone ? null : d };
    }),
  });
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET docs": docs };
