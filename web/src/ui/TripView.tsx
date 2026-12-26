// Trip info: the brief (flights, stays, to-dos: simple formatting, never raw HTML), and its history.
import { useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "../data/store";
import { db } from "../data/sync";
import { BackBtn } from "./detail/BackBtn";
import { Linked } from "./detail/Words";
import { useMayEdit } from "../lib/roster";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { field, lang, textDir, useT } from "../i18n";
import { useFieldInView } from "./add/useFieldInView";
import { useFocusBack } from "./add/useFocusBack";

/** The heading of the trip info. */
export const TripHead = () => {
  const t = useT();
  return (
    <>
      <BackBtn label={t("Places")} />
      <h2>{t("Trip info")}</h2>
    </>
  );
};

/** Tiny safe formatter for the brief: ## headings, - lists, **bold**, [text](https://…) and bare addresses and phone numbers. Builds React nodes, never HTML. */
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
  const plain = (text: string) => <Linked key={parts.length} line={text} />;
  let last = 0;
  for (const match of line.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)|\*\*([^*]+)\*\*/g)) {
    const [all, label, url, bold] = match;
    if (match.index > last) parts.push(plain(line.slice(last, match.index)));
    if (label)
      parts.push(
        <a key={parts.length} href={url} target="_blank" rel="noopener noreferrer">
          {label}
        </a>,
      );
    else parts.push(<b key={parts.length}>{bold}</b>);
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
  useFieldInView();
  const save = (e: FormEvent) => {
    e.preventDefault();
    // Saved only if it was changed here: an untouched form must not put old text back over someone else's edit.
    const changed = editing.draft !== editing.was;
    if (changed && !db.setBrief(editing.draft, isTranslation ? editing.lang : null, editing.was)) return; // the text stays, to be copied
    setEditing(null);
    useApp.getState().toast(changed ? t("Saved") : t("No changes"));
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

/** The trip info: the brief, or for who may write it what belongs here. */
export function TripBody() {
  const t = useT();
  const assistant = useApp((s) => s.assistant);
  const brief = useApp((s) => s.brief);
  const loaded = useApp((s) => s.loaded);
  const canEdit = useMayEdit();
  const [editing, setEditing] = useState<Editing | null>(null);
  const editButton = useFocusBack(!!editing);
  const typed = !!editing && editing.draft !== editing.was;
  useUnsaved(typed);
  useAsks(typed);
  if (editing) return <BriefEditor editing={editing} setEditing={setEditing} />;
  const text = field(brief as Record<string, unknown> | null, "text");
  const edit = () => setEditing({ was: text, draft: text, lang: lang() });
  if (!loaded) return <p className="small">{t("Loading…")}</p>;
  return (
    <>
      {assistant && <p className="small">{t("An assistant reads this too, so keep it up to date.")}</p>}
      <div className="brief" id="briefView">
        {text ? (
          <Brief text={text} />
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
    </>
  );
}
