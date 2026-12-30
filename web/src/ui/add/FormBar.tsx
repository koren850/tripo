// The lines that the three place forms share: the one about a draft ("Start over"), the one about a translation, the bar
// with Save and Discard, and deleting a place. A question has the focus on its safe answer, and "Keep" gives it back to the
// button that asked.
import { useState } from "react";
import { locale, useT } from "../../i18n";
import { useApp } from "../../data/store";
import { goBack } from "../../lib/nav";
import { useMayEdit } from "../../lib/roster";
import { useFocusBack } from "./useFocusBack";
import type { PlaceForm } from "./usePlaceForm";

/** "This is your draft from …" */
export function DraftLine({ at }: { at: number }) {
  const t = useT();
  const when = new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  return <span>{t("This is your draft from {when}.", { when })}</span>;
}

/** That line, with a way to start over. Nothing for a form without a draft. */
export function DraftNotice({ form, startOver }: { form: PlaceForm; startOver: () => void }) {
  const t = useT();
  const [asking, ask] = useState(false);
  const asker = useFocusBack(asking);
  if (!form.draft) return null;
  if (asking)
    return (
      <p className="hint draft" id="f-draft">
        <span role="alert">{t("Throw away what you typed?")}</span>
        <button type="button" className="btn" id="f-over-no" autoFocus onClick={() => ask(false)}>
          {t("Keep")}
        </button>
        <button
          type="button"
          className="btn danger"
          id="f-over2"
          onClick={() => {
            form.settle();
            startOver();
          }}
        >
          {t("Start over")}
        </button>
      </p>
    );
  return (
    <p className="hint draft" id="f-draft">
      <DraftLine at={form.draft.at} />{" "}
      <button type="button" className="btn" id="f-over" ref={asker} onClick={() => ask(true)}>
        {t("Start over")}
      </button>
    </p>
  );
}

/** Someone deleted the place while its form is open. */
export function GoneNotice({ form: { id, isGone } }: { form: PlaceForm }) {
  const t = useT();
  const who = useApp((s) => (id ? s.deletedBy[id] : ""));
  // (the region is there before its text: only then is the text read out)
  return (
    <div role="alert" className="gone">
      {isGone && (
        <p className="note" id="f-gone">
          {who ? t("{who} deleted this place.", { who }) : t("This place was deleted.")}
        </p>
      )}
    </div>
  );
}

/** What is typed in another language than the place's own is a translation. */
export function TranslationNotice({ form }: { form: PlaceForm }) {
  const t = useT();
  if (!form.isTranslation) return null;
  return <p className="small">{t("You’re editing the translation. The original text stays as it is.")}</p>;
}

/** Save, and Discard once something was typed. Saving waits for a photo that is on its way. A place that was deleted
 *  meanwhile can be added again, by who may add places. */
export function SaveBar({ form: { dirty, isUploading, isGone, settle, twin } }: { form: PlaceForm }) {
  const t = useT();
  const mayAdd = useMayEdit();
  const [asking, ask] = useState(false);
  const asker = useFocusBack(asking);
  const save = isGone ? t("Add it again") : t("Save");
  if (asking)
    return (
      <div className="formbar" key="asking" /* a bar of its own, so that "Keep" gets the focus */>
        <span role="alert">{t("Throw away what you typed?")}</span>
        <button type="button" className="btn" autoFocus onClick={() => ask(false)}>
          {t("Keep")}
        </button>
        <button
          type="button"
          className="btn danger"
          id="f-discard2"
          onClick={() => {
            settle();
            goBack();
          }}
        >
          {t("Discard")}
        </button>
      </div>
    );
  return (
    <div className="formbar">
      {twin && <span className="small twinagain">{t("“{name}” is already on the map.", { name: twin.name })}</span>}
      {dirty && (
        <button type="button" className="btn" id="f-discard" ref={asker} onClick={() => ask(true)}>
          {t("Discard")}
        </button>
      )}
      {(!isGone || mayAdd) && (
        <button
          className="btn primary"
          type="submit"
          disabled={isUploading}
          title={isUploading ? t("Uploading…") : undefined}
        >
          {isUploading ? t("Uploading…") : save}
        </button>
      )}
    </div>
  );
}

/** Delete the place, for who may. */
export function DeletePlace({ name, onDelete }: { name: string; onDelete: () => void }) {
  const t = useT();
  const isOwner = useApp((s) => s.role === "owner");
  const [asking, ask] = useState(false);
  const asker = useFocusBack(asking);
  if (!asking)
    return (
      <button type="button" className="btn danger delplace" id="f-del" ref={asker} onClick={() => ask(true)}>
        {t("Delete")}
      </button>
    );
  return (
    <div id="f-confirm" className="note" role="group" aria-labelledby="f-confirm-q">
      <b id="f-confirm-q">{t("Delete “{name}”?", { name })}</b>{" "}
      {isOwner
        ? t("This removes it for everyone. You can bring it back from the history (Settings → History).")
        : t("This removes it for everyone. You can bring it back from the history (⋯ → History).")}
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn danger" id="f-del2" onClick={onDelete}>
          {t("Delete")}
        </button>
        <button type="button" className="btn" id="f-keep" autoFocus onClick={() => ask(false)}>
          {t("Keep")}
        </button>
      </div>
    </div>
  );
}
