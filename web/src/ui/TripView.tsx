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
  const current = useApp((s) => s.lang);
  const langs = useApp((s) => s.langs);
  if (langs.length < 2) return null; // an English-only trip
  return (
    <>
      <h4 style={{ margin: "4px 0 0" }}>{t("Language")}</h4>
      <nav className="langsel" aria-label="Language">
        {langs.map((l) => (
          <button key={l.code} lang={l.code} aria-pressed={current === l.code} onClick={() => chooseLang(l.code)}>
            {l.name}
          </button>
        ))}
      </nav>
    </>
  );
}

/** The bold parts and links in a line of the brief: **bold**, [text](https://…) and bare https links (shown as an arrow). */
function inline(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\((https?:[^)\s]+)\)|(https?:\/\/[^\s<)]+)|\*\*([^*]+)\*\*/g;
  let end = 0; // of what is done
  let key = 0;
  for (const match of line.matchAll(pattern)) {
    const [whole, linkText, linkUrl, bareUrl, bold] = match;
    if (match.index > end) out.push(line.slice(end, match.index));
    if (linkText)
      out.push(
        <a key={key++} href={linkUrl} target="_blank" rel="noopener noreferrer">
          {linkText}
        </a>,
      );
    else if (bareUrl)
      out.push(
        <a key={key++} href={bareUrl} target="_blank" rel="noopener noreferrer">
          ↗
        </a>,
      );
    else out.push(<b key={key++}>{bold}</b>);
    end = match.index + whole.length;
  }
  if (end < line.length) out.push(line.slice(end));
  return out;
}
/** The brief with its simple formatting: ## headings, - lists, and what inline() knows. Builds React nodes, never HTML. */
function Brief({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = []; // of the list that is being read
  const endList = () => {
    if (items.length) {
      blocks.push(<ul key={blocks.length}>{items}</ul>);
      items = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const isItem = /^[-•]\s+/.test(line);
    if (!isItem) endList();
    if (!line) continue;
    if (line.startsWith("## ")) blocks.push(<h3 key={blocks.length}>{inline(line.slice(3))}</h3>);
    else if (isItem) items.push(<li key={items.length}>{inline(line.replace(/^[-•]\s+/, ""))}</li>);
    else blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  endList();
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
  const [editing, setEditing] = useState<{ was: string; draft: string; language: string } | null>(null);
  const typed = !!editing && editing.draft !== editing.was;
  useUnsaved(typed);
  useAsks(typed);
  const text = field(brief as Record<string, unknown> | null, "text");
  const empty = loaded ? t("Nothing here yet.") : t("Loading…");
  const inBase = (editing?.language ?? lang()) === "en";
  if (editing !== null)
    return (
      <form
        className="form"
        id="bf"
        onSubmit={(e) => {
          e.preventDefault();
          // Saved only if it was changed here: an untouched form must not put old text back over someone else's edit.
          const changed = editing.draft !== editing.was;
          if (changed && !db.setBrief(editing.draft, inBase ? null : editing.language, editing.was)) return; // the text stays, to be copied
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
        {text ? <Brief text={text} /> : empty}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {canEdit && (
          <button
            className="btn"
            id="briefEdit"
            onClick={() => setEditing({ was: text, draft: text, language: lang() })}
          >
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
