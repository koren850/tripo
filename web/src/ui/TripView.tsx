// Trip info: the brief (flights, stays, to-dos: simple formatting, never raw HTML), and its history. Who may edit but isn't an owner
// also imports places from here: an owner does it in the settings.
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../data/store";
import { db, saySaved } from "../data/sync";
import { safeUrl } from "../lib/links";
import { BackBtn } from "./detail/BackBtn";
import { Linked } from "./detail/Words";
import { useBackStep } from "../lib/nav";
import { useMayEdit } from "../lib/roster";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { field, isOriginalIn, textDir, textLang, useT } from "../i18n";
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

/** "[ ] Buy tickets", also in a list: [what stands before the box, what is in it, the words]. */
const TODO = /^(\s*(?:[-•]\s+)?)\[([ xX]?)\]\s+(.*)$/;
/** The text with the box of this line ticked, or empty again. */
function ticked(text: string, at: number) {
  const lines = text.split("\n");
  lines[at] = lines[at].replace(TODO, (_, start, box, words) => `${start}[${box.trim() ? " " : "x"}] ${words}`);
  return lines.join("\n");
}
/** Tiny safe formatter for the brief: ## headings, - lists, [ ] boxes to tick, **bold**, [text](https://…) and bare addresses
 *  and phone numbers. Builds React nodes, never HTML. onTick: with the number of the line; without it nobody can tick. */
function Brief({ text, onTick }: { text: string; onTick?: (line: number) => void }) {
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = []; // of the list that is open
  const endList = () => {
    if (items.length) {
      blocks.push(<ul key={blocks.length}>{items}</ul>);
      items = [];
    }
  };
  for (const [at, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    const todo = TODO.exec(line);
    if (todo) {
      items.push(
        <li key={items.length} className="todo">
          <label>
            <input type="checkbox" checked={!!todo[2].trim()} disabled={!onTick} onChange={() => onTick?.(at)} />
            <span>{inline(todo[3])}</span>
          </label>
        </li>,
      );
      continue;
    }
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
/** The links (an address may hold brackets of its own) and bold words within one line. */
function inline(line: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const plain = (text: string) => <Linked key={parts.length} line={text} />;
  let last = 0;
  for (const match of line.matchAll(/\[([^\]]+)\]\((https?:(?:[^()\s]|\([^()\s]*\)|\()+)\)|\*\*([^*]+)\*\*/g)) {
    const [all, label, url, bold] = match;
    if (match.index > last) parts.push(plain(line.slice(last, match.index)));
    // (the same rule as in a place: one that hides where it leads stays text)
    if (label && !safeUrl(url)) parts.push(plain(all));
    else if (label)
      parts.push(
        <a key={parts.length} href={url} target="_blank" rel="noopener noreferrer">
          {label}
        </a>,
      );
    else parts.push(<b key={parts.length}>{inline(bold)}</b>);
    last = match.index + all.length;
  }
  if (last < line.length) parts.push(plain(line.slice(last)));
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
  const hasOriginal = useApp((s) => !isOriginalIn(s.brief, "text", editing.lang));
  useFieldInView();
  const cancel = () => {
    const close = () => setEditing(null);
    if (editing.draft === editing.was) close();
    else useApp.setState({ leaving: close }); // "Leave without saving?", as with the button at the top
  };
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
      {isTranslation && hasOriginal && (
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
          {t("## makes a heading, - a list, [ ] a box to tick, **bold**")}
        </span>
      </div>
      <div className="formbar">
        <button type="button" className="btn" id="bc" onClick={cancel}>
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

/** The trip info: the brief, or for who may write it what belongs here. */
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
  const edit = () => setEditing({ was: text, draft: text, lang: textLang() });
  const tick = (line: number) => db.setBrief(ticked(text, line), textLang() === "en" ? null : textLang(), text);
  if (!loaded) return <p className="small">{t("Loading…")}</p>;
  return (
    <>
      {assistant && <p className="small">{t("An assistant reads this too, so keep it up to date.")}</p>}
      <div className="brief" id="briefView">
        {text ? (
          <Brief text={text} onTick={canEdit ? tick : undefined} />
        ) : (
          <p>
            {t("Nothing here yet.")}
            {canEdit && ` ${t("Write down what everyone needs: flights, bookings, to-dos, links.")}`}
          </p>
        )}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {canEdit && (
          <button type="button" className={text ? "btn" : "btn primary"} id="briefEdit" ref={editButton} onClick={edit}>
            {text ? t("Edit") : t("Write it down")}
          </button>
        )}
        {/* (never written: no history either) */}
        {brief && (
          <button type="button" className="btn" onClick={() => useApp.getState().openHistory("brief")}>
            {t("History")}
          </button>
        )}
      </div>
      {canEdit && !isOwner && (
        <button type="button" className="linkbtn toimport" id="importPlaces" onClick={() => turnTo(true)}>
          {t("Import places from a file")}
        </button>
      )}
    </>
  );
}
