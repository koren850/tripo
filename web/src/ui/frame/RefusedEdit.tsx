// One edit that the server refused, in the list "Not saved": what it was about, what it was, why it was refused, what was
// typed, and what is there now after a conflict.
import { PLACE_FIELDS, parseCommentId } from "../../../../lib/schema.ts";
import { keepBoth, type Rejected } from "../../data/outbox";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { t, tk, useT } from "../../i18n";
import { LABEL } from "../activity/words";

/** The texts of a place or of the trip info: shown as they were typed, so that they can be read and copied. */
const TYPED: Record<string, string> = {
  name: tk("Name"),
  about: tk("About"),
  hours: tk("Hours"),
  tips: tk("Tips"),
  notes: tk("Notes"),
  address: tk("Address"),
  bookHow: tk("How to book"),
  text: tk("Trip info"),
};
const isTyped = (entry: [string, unknown]): entry is [string, string] =>
  Object.hasOwn(TYPED, entry[0]) && typeof entry[1] === "string" && !!entry[1];
/** The texts inside a refused edit (translations too). */
function typedIn(body: Record<string, unknown> | undefined): [string, string][] {
  const tr = Object.values((body?.tr || {}) as Record<string, Record<string, unknown> | null>);
  return [body, ...tr].flatMap((texts) => Object.entries(texts || {})).filter(isTyped);
}

/** What a press on a switch meant: [on, off]. */
const SWITCHES: Record<string, [on: string, off: string]> = {
  done: [tk("Mark as visited"), tk("Mark as not visited")],
  must: [tk("Recommend to the group"), tk("No longer recommend it")],
  booked: [tk("Mark as booked"), tk("Remove the “Booked” mark")],
  want: [tk("Want to go"), tk("No longer want to go")],
};
const isSwitch = ([field, value]: [string, unknown]) => Object.hasOwn(SWITCHES, field) && typeof value === "boolean";

/** What the edit was, in words. The texts that were typed stand below by themselves. */
export function whatItWas({ kind, col, body }: Pick<Rejected, "kind" | "col" | "body">): string[] {
  if (col === "comments") return [kind === "delete" ? t("Delete this comment") : t("Comment")];
  if (kind === "delete") return [col === "marks" ? t(SWITCHES.want[1]) : t("Delete")];
  if (kind === "restore") return [t("Undo")];
  if (kind === "create") return [t("Add a place")];
  const fields = Object.entries(body || {}).filter((entry) => !isTyped(entry) && entry[0] !== "tr");
  const switches = fields.filter(isSwitch).map(([field, on]) => t(SWITCHES[field][on ? 0 : 1]));
  const others = fields.filter((entry) => !isSwitch(entry) && Object.hasOwn(LABEL, entry[0]));
  const names = [...new Set(others.map(([field]) => t(LABEL[field])))]; // (latitude and longitude are one "position")
  return [...switches, ...(names.length ? [t("Change: {what}", { what: names.join(", ") })] : [])];
}

/** Why the server refused it, in plain words. */
function whyNot(edit: Rejected) {
  if (edit.error === "other_person") {
    const who = useApp.getState().roster.find((p) => p.id === edit.who)?.name;
    return who
      ? t("Made while {who} was signed in on this device.", { who })
      : t("Made while someone else was signed in on this device.");
  }
  if (edit.error === "conflict")
    return t("The same text was changed after you started: by someone else, or by you on another screen.");
  if (edit.error === "never_saved") return t("This place was never saved, so there is nothing to change.");
  if (edit.error === "quota")
    return t("This trip has no space left. An owner can make room: Settings → Stats and storage.");
  if (edit.status === 404) return t("That place was deleted on another phone.");
  if (edit.error === "owner_only") return t("Only the trip’s owner can do this.");
  if (edit.error === "archived") return t("This trip is archived, so nothing can be changed.");
  if (edit.status === 403) return t("You can only view this map.");
  return edit.message || t("The map refused this change.");
}

const Typed = ({ label, text }: { label: string; text: string }) => (
  <p className="typed">
    <span className="status">{label}: </span>
    <bdi>{text}</bdi>
  </p>
);

/** How long a note may be (as in its field, detail/Notes.tsx). */
const NOTE_MAX = PLACE_FIELDS.notes.max!;

/** Which place it was about. A wish is kept under "<place>.<person>". */
const placeOf = ({ col, id }: Rejected) =>
  col === "marks" ? id.slice(0, id.lastIndexOf(".")) : (col === "comments" && parseCommentId(id)?.placeId) || id;
/** What the field `text` holds. */
const labelOf = (col: string, field: string) => (col === "comments" ? t("Comment") : t(TYPED[field]));

/** One of them, with what can be done about it. */
export function RefusedEdit({ edit }: { edit: Rejected }) {
  const t = useT();
  const place = useApp((s) => s.places.get(placeOf(edit)));
  const { key, col, status, error, body, theirs } = edit;
  const both = error === "conflict" && col === "places" ? keepBoth(edit, NOTE_MAX) : null;
  return (
    <section className="refused">
      <b>{col === "trip" ? t("Trip info") : <bdi>{place?.name || edit.name || t("a place")}</bdi>}</b>
      {whatItWas(edit).map((what) => (
        <span key={what}> · {what}</span>
      ))}
      <p className="status">{whyNot(edit)}</p>
      {typedIn(body).map(([field, text], i) => (
        <Typed key={i} label={theirs ? `${labelOf(col, field)} (${t("yours")})` : labelOf(col, field)} text={text} />
      ))}
      {typedIn(theirs).map(([field, text], i) => (
        <Typed key={`t${i}`} label={`${t(TYPED[field])} (${t("on the map now")})`} text={text} />
      ))}
      <div className="row">
        {both && (
          <button type="button" className="btn" onClick={() => db.retry(key, both)}>
            {t("Keep both")}
          </button>
        )}
        {status !== 404 && (
          <button type="button" className="btn" onClick={() => db.retry(key)}>
            {error === "conflict" ? t("Use mine instead") : t("Try again")}
          </button>
        )}
        <button type="button" className="btn danger" onClick={() => db.discard(key)}>
          {t("Discard")}
        </button>
      </div>
    </section>
  );
}
