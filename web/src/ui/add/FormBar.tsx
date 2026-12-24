// What the place form asks twice: the line about a draft ("Start over"), the bar with Save and Discard, and deleting a place.
// Whether a question is open is kept by the form (`asking`), so it stays when the form around it is drawn anew.
// A question has the focus on its safe answer, and "Keep" gives it back to the button that asked.
import { locale, useT } from "../../i18n";
import { useFocusBack } from "./useFocusBack";

type Question = { asking: boolean; ask: (open: boolean) => void };

/** "This is your draft from …", with a way to start over. at: when it was kept. */
export function DraftNotice({ at, asking, ask, onStartOver }: Question & { at: number; onStartOver: () => void }) {
  const t = useT();
  const asker = useFocusBack(asking);
  if (asking)
    return (
      <p className="hint draft" id="f-draft">
        <span role="alert">{t("Throw away what you typed?")}</span>
        <button type="button" className="btn" id="f-over-no" autoFocus onClick={() => ask(false)}>
          {t("Keep")}
        </button>
        <button type="button" className="btn danger" id="f-over2" onClick={onStartOver}>
          {t("Start over")}
        </button>
      </p>
    );
  const when = new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  return (
    <p className="hint draft" id="f-draft">
      <span>{t("This is your draft from {when}.", { when })}</span>{" "}
      <button type="button" className="btn" id="f-over" ref={asker} onClick={() => ask(true)}>
        {t("Start over")}
      </button>
    </p>
  );
}

/** Save and Discard. dirty: there is something to discard. uploading: a photo is on its way, and saving waits for it. */
export function SaveBar({
  dirty,
  uploading,
  asking,
  ask,
  onDiscard,
}: Question & { dirty: boolean; uploading: boolean; onDiscard: () => void }) {
  const t = useT();
  const asker = useFocusBack(asking);
  if (asking)
    return (
      <div className="formbar" key="asking" /* a bar of its own, so that "Keep" gets the focus */>
        <span role="alert">{t("Throw away what you typed?")}</span>
        <button type="button" className="btn" autoFocus onClick={() => ask(false)}>
          {t("Keep")}
        </button>
        <button type="button" className="btn danger" id="f-discard2" onClick={onDiscard}>
          {t("Discard")}
        </button>
      </div>
    );
  return (
    <div className="formbar">
      {dirty && (
        <button type="button" className="btn" id="f-discard" ref={asker} onClick={() => ask(true)}>
          {t("Discard")}
        </button>
      )}
      <button
        className="btn primary"
        type="submit"
        disabled={uploading}
        title={uploading ? t("Uploading…") : undefined}
      >
        {uploading ? t("Uploading…") : t("Save")}
      </button>
    </div>
  );
}

/** Delete the place, for the trip's owner. */
export function DeletePlace({ name, asking, ask, onDelete }: Question & { name: string; onDelete: () => void }) {
  const t = useT();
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
      {t("This removes it for everyone. You can bring it back from the history (Settings → History).")}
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
