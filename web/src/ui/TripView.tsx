// Trip info: the brief (flights, stays, to-dos: simple formatting, never raw HTML), the language picker, and links to
// People and Activity. Who may edit but isn't an owner also imports places from here: an owner does it in the settings.
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../data/store";
import { db, chooseLang, saySaved } from "../data/sync";
import { BackBtn } from "./detail/BackBtn";
import { useBackStep } from "../lib/nav";
import { useMayEdit } from "../lib/roster";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { field, lang, textDir, useT } from "../i18n";
import { closePage, turnTo, usePage } from "./add/page";
import { useFieldInView } from "./add/useFieldInView";
import { useFocusBack } from "./add/useFocusBack";

const ImportPlaces = lazy(() => import("./add/Import"));

/** The heading of the trip info. */
export const TripHead = () => {
  const t = useT();
  const importing = usePage((s) => s.importing);
  if (importing)
    return (
      <>
        <BackBtn label={t("Trip info")} onClick={() => turnTo(false)} />
        <h2 tabIndex={-1} id="importTitle">
          {t("Import places")}
        </h2>
      </>
    );
  return (
    <>
      <BackBtn label={t("Places")} />
      <h2>{t("Trip info")}</h2>
    </>
  );
};

/** Language picker: saved to the person, so all their devices follow. */
export function LangPicker() {
  const t = useT();
  const cur = useApp((s) => s.lang);
  const langs = useApp((s) => s.langs);
  if (langs.length < 2) return null; // an English-only trip
  return (
    <>
      <h3 className="langhead">{t("Language")}</h3>
      <nav className="langsel" aria-label="Language">
        {langs.map((l) => (
          <button key={l.code} lang={l.code} aria-pressed={cur === l.code} onClick={() => chooseLang(l.code)}>
            {l.name}
          </button>
        ))}
      </nav>
    </>
  );
}

/** Tiny safe formatter for the brief: ## headings, - lists, **bold**, [text](https://…) and bare https links. Builds React nodes, never HTML. */
function Brief({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = []; // of the list that is open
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
/** The links and bold words within one line. */
function inline(line: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const link = (url: string, label: string) => (
    <a key={parts.length} href={url} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
  let last = 0;
  for (const match of line.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)|(https?:\/\/[^\s<)]+)|\*\*([^*]+)\*\*/g)) {
    const [all, label, url, bareUrl, bold] = match;
    if (match.index > last) parts.push(line.slice(last, match.index));
    if (label) parts.push(link(url, label));
    else if (bareUrl) parts.push(link(bareUrl, "↗"));
    else parts.push(<b key={parts.length}>{bold}</b>);
    last = match.index + all.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

/** What is being written. was: the text when editing started. lang: its language; the app's may change meanwhile, on another
 *  device too. */
type Editing = { was: string; draft: string; lang: string };

/** The field for the trip info. */
function BriefEditor({
  editing,
  setEditing,
}: {
  editing: Editing;
  setEditing: (editing: Editing | null) => void; // null: saved, or cancelled
}) {
  const t = useT();
  const isTranslation = editing.lang !== "en";
  useFieldInView();
  const save = (e: FormEvent) => {
    e.preventDefault();
    // Saved only if it was changed here: an untouched form must not put old text back over someone else's edit.
    const changed = editing.draft !== editing.was;
    if (changed && !db.setBrief(editing.draft, isTranslation ? editing.lang : null, editing.was)) return; // the text stays, to be copied
    setEditing(null);
    if (changed) saySaved();
    else useApp.getState().toast(t("No changes"));
  };
  return (
    <form className="form fill" id="bf" onSubmit={save}>
      {isTranslation && (
        <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>
      )}
      <div className="lbl briefedit">
        <textarea
          id="bt"
          dir={textDir(editing.draft)}
          autoFocus
          aria-label={t("Trip info")}
          aria-describedby="bt-how"
          value={editing.draft}
          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
        />
        <span className="small" id="bt-how">
          {t("## makes a heading, - a list, **bold**")}
        </span>
      </div>
      <div className="formbar">
        <button type="button" className="btn" id="bc" onClick={() => setEditing(null)}>
          {t("Cancel")}
        </button>
        <button type="submit" className="btn primary">
          {t("Save")}
        </button>
      </div>
    </form>
  );
}

/** The import is a page of its own: its heading gets the focus, and on the way back the button that opened it. */
function useImportPage() {
  const importing = usePage((s) => s.importing);
  const was = useRef(importing);
  useEffect(() => closePage, []);
  useBackStep(importing, () => turnTo(false));
  useEffect(() => {
    if (was.current === importing) return;
    was.current = importing;
    document.getElementById(importing ? "importTitle" : "importPlaces")?.focus({ preventScroll: importing });
  }, [importing]);
  return importing;
}

/** The trip info: language, the brief, and what is saved on this phone. */
export function TripBody() {
  const t = useT();
  const assistant = useApp((s) => s.assistant);
  const brief = useApp((s) => s.brief);
  const loaded = useApp((s) => s.loaded);
  const canEdit = useMayEdit();
  const isOwner = useApp((s) => s.role === "owner");
  const importing = useImportPage();
  const [editing, setEditing] = useState<Editing | null>(null);
  const editButton = useFocusBack(!!editing);
  const typed = !!editing && editing.draft !== editing.was;
  useUnsaved(typed);
  useAsks(typed);
  if (editing) return <BriefEditor editing={editing} setEditing={setEditing} />;
  if (importing)
    return (
      <Suspense fallback={<div className="status">{t("Loading…")}</div>}>
        <ImportPlaces />
      </Suspense>
    );
  const text = field(brief as Record<string, unknown> | null, "text");
  const nothing = loaded ? t("Nothing here yet.") : t("Loading…");
  return (
    <>
      <LangPicker />
      <p className="small">
        {t("Flights, stays, bookings and to-dos.")}
        {assistant && ` ${t("An assistant reads this too, so keep it up to date.")}`}
      </p>
      <div className="brief" id="briefView">
        {text ? <Brief text={text} /> : nothing}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {canEdit && (
          <button
            className="btn"
            id="briefEdit"
            ref={editButton}
            onClick={() => setEditing({ was: text, draft: text, lang: lang() })}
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
      {canEdit && !isOwner && (
        <button type="button" className="linkbtn toimport" id="importPlaces" onClick={() => turnTo(true)}>
          {t("Import places from a file")}
        </button>
      )}
    </>
  );
}
