// Trip info: the brief (flights, stays, to-dos: simple formatting, never raw HTML), the language picker, and links to
// People and Activity.
import { useState, type ReactNode } from "react";
import { useApp } from "../data/store";
import { db, chooseLang } from "../data/sync";
import { BackBtn } from "./views";
import { mayEdit } from "../lib/roster";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { field, lang, useT } from "../i18n";

/** The heading of the trip info. */
export const TripHead = () => {
  const t = useT();
  return (
    <>
      <BackBtn label={t("Places")} />
      <h2 style={{ textAlign: "end" }}>{t("Trip info")}</h2>
    </>
  );
};

/** Language picker: saved to the person, so all their devices follow. */
export function LangPicker() {
  const t = useT();
  const cur = useApp((s) => s.lang);
  const LANGS = useApp((s) => s.langs);
  if (LANGS.length < 2) return null; // an English-only trip
  return (
    <>
      <h4 style={{ margin: "4px 0 0" }}>{t("Language")}</h4>
      <nav className="langsel" aria-label="Language">
        {LANGS.map((l) => (
          <button key={l.code} lang={l.code} aria-pressed={cur === l.code} onClick={() => chooseLang(l.code)}>
            {l.name}
          </button>
        ))}
      </nav>
    </>
  );
}

/** Tiny safe formatter for the brief: ## headings, - lists, **bold**, [text](https://…) and bare https links. Builds React nodes, never HTML. */
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\((https?:[^)\s]+)\)|(https?:\/\/[^\s<)]+)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    if (m[1])
      out.push(
        <a key={k++} href={m[2]} target="_blank" rel="noopener noreferrer">
          {m[1]}
        </a>,
      );
    else if (m[3])
      out.push(
        <a key={k++} href={m[3]} target="_blank" rel="noopener noreferrer">
          ↗
        </a>,
      );
    else out.push(<b key={k++}>{m[4]}</b>);
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
function Brief({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let ul: ReactNode[] = [];
  const flush = () => {
    if (ul.length) {
      blocks.push(<ul key={blocks.length}>{ul}</ul>);
      ul = [];
    }
  };
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    const li = /^[-•]\s+/.test(l);
    if (!li) flush();
    if (!l) continue;
    if (l.startsWith("## ")) blocks.push(<h3 key={blocks.length}>{inline(l.slice(3))}</h3>);
    else if (li) ul.push(<li key={ul.length}>{inline(l.replace(/^[-•]\s+/, ""))}</li>);
    else blocks.push(<p key={blocks.length}>{inline(l)}</p>);
  }
  flush();
  return <>{blocks}</>;
}

/** The trip info: language, the brief, and what is saved on this phone. */
export function TripBody() {
  const t = useT();
  const assistant = useApp((s) => s.assistant);
  const brief = useApp((s) => s.brief);
  const loaded = useApp((s) => s.loaded);
  const canEdit = useApp((s) => mayEdit(s.role));
  // The draft, the text as it was when editing started, and its language: the app's may change meanwhile, on another device too.
  const [editing, setEditing] = useState<{ was: string; draft: string; l: string } | null>(null);
  const typed = !!editing && editing.draft !== editing.was;
  useUnsaved(typed);
  useAsks(typed);
  const text = field(brief as Record<string, unknown> | null, "text");
  const inBase = (editing?.l ?? lang()) === "en";
  if (editing !== null)
    return (
      <form
        className="form"
        id="bf"
        onSubmit={(e) => {
          e.preventDefault();
          // Saved only if it was changed here: an untouched form must not put old text back over someone else's edit.
          const changed = editing.draft !== editing.was;
          if (changed && !db.setBrief(editing.draft, inBase ? null : editing.l, editing.was)) return; // the text stays, to be copied
          setEditing(null);
          useApp.getState().toast(changed ? t("Saved") : t("No changes"));
        }}
      >
        {!inBase && <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>}
        <textarea
          id="bt"
          style={{ minHeight: "55vh" }}
          value={editing.draft}
          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
        />
        <div className="row">
          <button className="btn primary">{t("Save")}</button>
          <button type="button" className="btn" id="bc" onClick={() => setEditing(null)}>
            {t("Cancel")}
          </button>
        </div>
      </form>
    );
  return (
    <>
      <LangPicker />
      <p className="small">
        {t("Flights, stays, bookings and to-dos.")}
        {assistant && ` ${t("An assistant reads this too, so keep it up to date.")}`}
      </p>
      <div className="brief" id="briefView">
        {text ? <Brief text={text} /> : loaded ? t("Nothing here yet.") : t("Loading…")}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {canEdit && (
          <button className="btn" id="briefEdit" onClick={() => setEditing({ was: text, draft: text, l: lang() })}>
            {t("Edit")}
          </button>
        )}
        <button className="btn" onClick={() => useApp.getState().openHistory("brief")}>
          {t("History")}
        </button>
        <button className="btn" id="peopleBtn" onClick={() => useApp.getState().openPeople("trip")}>
          {t("People")}
        </button>
        <a className="btn" href="/#trips">
          {t("All your trips")}
        </a>
      </div>
    </>
  );
}
