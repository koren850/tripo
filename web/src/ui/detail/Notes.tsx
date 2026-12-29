// The one shared note on a place. In a group people write comments (Comments.tsx): there the note shows only where one has been
// written. Alone on a trip it is one's own, written right where it is read. What is typed is kept like the form's (add/drafts.ts), and
// saved by the same rules: only the notes are sent, in another language as a translation, and if someone else has changed
// them meanwhile, "Not saved" shows both texts.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useApp } from "../../data/store";
import { db, saySaved } from "../../data/sync";
import { field, isOriginalIn, textDir, textLang, useT } from "../../i18n";
import { isWide } from "../../lib/layout";
import type { Place } from "../../lib/places";
import { useGroup, useMayEdit, useMayNote } from "../../lib/roster";
import { draftOf } from "../add/drafts";
import { DraftLine } from "../add/FormBar";
import { buildPatch, formValues, hasTyped, languageOf, longest, type Values } from "../add/formValues";
import { useFieldInView } from "../add/useFieldInView";
import { useFocusBack } from "../add/useFocusBack";
import { useFormDraft } from "../add/useFormDraft";
import { Icon, named } from "../icons";
import { raiseDrawer } from "./raise";
import { Words } from "./Words";

/** This phone's draft of the place: of its notes alone, or of more, which only the form can show. */
function draftKind(id: string): "notes" | "more" | null {
  const draft = draftOf<Values>(id);
  if (!draft) return null;
  const opened = formValues(draft.start, id, draft.lang || textLang(languageOf(draft.start)));
  const { values } = draft;
  return hasTyped({ ...values, f: { ...values.f, notes: opened.f.notes } }, opened, id) ? "more" : "notes";
}

/** The notes, and for who may write them the way to do so. */
export function Notes({ id, p }: { id: string; p: Place }) {
  const t = useT();
  const canNote = useMayNote();
  const canEdit = useMayEdit();
  const group = useGroup();
  const [writing, setWriting] = useState(() => draftKind(id) === "notes");
  const [pressed, setPressed] = useState(false);
  const isOpen = writing && canNote;
  const button = useFocusBack(isOpen);
  const title = group ? t("Our notes") : t("My notes");
  if (isOpen) return <Editor id={id} p={p} title={title} focus={pressed} onClose={() => setWriting(false)} />;
  const write = () => {
    if (canEdit && draftKind(id) === "more") {
      useApp.getState().openForm(id);
      return;
    }
    if (!isWide()) raiseDrawer(); // (the keyboard takes the lower half)
    setPressed(true);
    setWriting(true);
  };
  const notes = field(p, "notes"); // (it may be there only in this language)
  if (!notes)
    return canNote && !group ? (
      <button type="button" className="btn addnote" id="noteEdit" ref={button} onClick={write}>
        <Icon n="edit" size={16} /> {t("Add a note")}
      </button>
    ) : null;
  return (
    <div className="block" id="notes">
      <div className="notehead">
        <h3>{title}</h3>
        {canNote && (
          <button type="button" id="noteEdit" ref={button} {...named(t("Edit note"))} onClick={write}>
            <Icon n="edit" size={16} />
          </button>
        )}
      </div>
      <Words text={notes} />
    </div>
  );
}

/** The field, with Save and Cancel. focus: it was opened by a press, and not because there is a draft. */
function Editor(props: { id: string; p: Place; title: string; focus: boolean; onClose: () => void }) {
  const { id, p, title, focus, onClose } = props;
  const t = useT();
  // What it starts with, once: later changes by others don't change an open field. (As usePlaceForm.ts does it.)
  const [{ draft, start, language, opened }] = useState(() => {
    const draft = draftOf<Values>(id);
    const start = draft?.start || { ...p };
    const language = draft?.lang || textLang(languageOf(start));
    return { draft, start, language, opened: formValues(start, id, language) };
  });
  const [text, setText] = useState(draft ? draft.values.f.notes : opened.f.notes);
  const [asking, ask] = useState(false);
  const cancel = useFocusBack(asking);
  const isFirst = useRef(true);
  const values = { ...opened, f: { ...opened.f, notes: text } };
  const { dirty, settle } = useFormDraft({ id, start, language }, values, opened, false, () => {
    // Deleted meanwhile: the form has the words now, and there the place can be added again. (Deleted here, on this page: the
    // list is open, with Undo, which brings the draft back too.)
    const { view, openForm } = useApp.getState();
    if (view === "detail") openForm(id);
  });
  useEffect(() => {
    useApp.setState({ noteTyped: dirty });
    return () => useApp.setState({ noteTyped: false });
  }, [dirty]);
  useFieldInView();
  const close = () => {
    settle();
    onClose();
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const { places, toast } = useApp.getState();
    const patch = buildPatch({ id, start, stored: places.get(id), opened, now: values, language });
    const isEmpty = !Object.keys(patch).length;
    if (!isEmpty && !db.patchPlace(id, patch, start)) return; // not allowed (any more), and said so: the text stays
    close();
    if (isEmpty) toast(t("No changes"));
    else saySaved();
  };
  return (
    <form className="form block notebox" id="nf" onSubmit={save}>
      {draft && <DraftLine at={draft.at} />}
      {language !== languageOf(start) && !isOriginalIn(start, "notes", language) && (
        <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>
      )}
      <label>
        {title}
        <textarea
          id="noteText"
          dir={textDir(text)}
          rows={Math.max(4, Math.min(10, text.split("\n").length + 1))}
          maxLength={longest("notes")}
          autoFocus={focus}
          value={text}
          onFocus={(e) => {
            if (isFirst.current) e.target.setSelectionRange(text.length, text.length); // go on where the note ends
            isFirst.current = false;
          }}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("Anything for us: who wants it, what to order, booking ref…")}
        />
      </label>
      {asking ? (
        <div className="row" key="asking" /* a row of its own, so that "Keep" gets the focus */>
          <span role="alert">{t("Throw away what you typed?")}</span>
          <button type="button" className="btn" autoFocus onClick={() => ask(false)}>
            {t("Keep")}
          </button>
          <button type="button" className="btn danger" id="noteDiscard" onClick={close}>
            {t("Discard")}
          </button>
        </div>
      ) : (
        <div className="row">
          <button type="submit" className="btn primary">
            {t("Save")}
          </button>
          <button
            type="button"
            className="btn"
            id="noteCancel"
            ref={cancel}
            onClick={() => (dirty ? ask(true) : close())}
          >
            {t("Cancel")}
          </button>
        </div>
      )}
    </form>
  );
}
