// GET docs?since=<seq>&epoch=<epoch>&lang=<code> → the documents changed after that number (deletions included), and who
// is asking. Without the trip's own epoch (a new phone, or a trip that was imported again) since is ignored: everything.
// Translations are trimmed to &lang, and of the app dictionaries (i18n/<code>) only that one and the person's own come
// whole (the others as their name), so a phone only downloads its own language.
import type { Ctx, Routes } from "../../lib/schema.ts";
import { isLangCode } from "../../lib/shared.ts";
import { answer } from "../http.ts";
import { getMeta } from "../trip/db.ts";
import { langOf, passkeyNeed } from "../trip/people.ts";
import { meOf } from "../trip/sessions.ts";

const wholeNumber = (text: string | null) => (/^\d{1,15}$/.test(text || "") ? Number(text) : 0);

/** A document as this phone gets it. langs: the languages it uses, the one it asked for first. */
function trimmed({ col, id, data }: any, langs: string[]) {
  const doc = JSON.parse(data);
  if (col === "i18n") return langs.includes(id) ? doc : { name: doc.name };
  const [lang] = langs;
  if (!doc.tr || !isLangCode(lang)) return doc;
  const { tr, ...rest } = doc;
  return tr[lang] ? { ...rest, tr: { [lang]: tr[lang] } } : rest;
}

function docs(req: Request, { db, actor, now }: Ctx) {
  const query = new URL(req.url).searchParams;
  const epoch = getMeta(db, "epoch");
  const since = query.get("epoch") === epoch ? wholeNumber(query.get("since")) : 0;
  // One synchronous run: nothing can be written between these reads, so seq never runs ahead of the documents.
  const rows = db.all(
    "SELECT col, id, data, version, seq, deleted FROM docs WHERE seq > ? ORDER BY seq",
    since,
  ) as any[];
  const saved = langOf(db, actor.id);
  // owner: whom to ask for more rights
  const roster = db
    .all("SELECT id, name, role FROM people WHERE revoked_at IS NULL AND role != 'assistant' ORDER BY created_at, id")
    .map(({ id, name, role }: any) => ({ id, name, ...(role === "owner" ? { owner: true } : {}) }));
  const passkey = passkeyNeed(db, actor, now);
  // the app speaks of assistants only when one can read along
  const hasAssistant =
    db.all("SELECT 1 FROM people WHERE role = 'assistant' AND token_hash IS NOT NULL AND revoked_at IS NULL LIMIT 1")
      .length > 0;
  const langs = [query.get("lang"), saved];
  return answer({
    epoch,
    seq: Number(getMeta(db, "seq")) || 0,
    me: { ...meOf(db, actor), ...(passkey ? { passkey } : {}) },
    roster,
    ...(hasAssistant ? { assistant: true } : {}),
    lang: saved, // the trip may not have it: then the app has texts for it, or shows English
    status: getMeta(db, "status"),
    ...(getMeta(db, "importing") ? { importing: true } : {}),
    docs: rows.map((row) => {
      const { col, id, version, seq } = row;
      const data = row.deleted ? null : trimmed(row, langs);
      const isGone = !data || (col === "meet" && data.until <= now); // an expired pin is not sent any more
      return { col, id, version, seq, deleted: isGone, data: isGone ? null : data };
    }),
  });
}

export const routes: Routes = { "GET docs": docs };
