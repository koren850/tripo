// One entry of the history: who did what to what, when, what it changed, and the button that brings that version back.
import type { ReactNode } from "react";
import { isRtl } from "../../../../lib/shared.js";
import { ASSISTANT_COLOR, personColor, photosSaid } from "../../lib/places";
import { own } from "../../lib/own";
import { mayEdit } from "../../lib/roster";
import { docOf } from "../../data/memory";
import { useApp } from "../../data/store";
import type { Entry } from "../../data/sync";
import { settingName } from "../admin/save";
import { Icon } from "../icons";
import { field, lang, names, t as tt, tk, tn, useT } from "../../i18n";
import { offerOf } from "./versions";
import { ACCESS, LABEL, VERB, deviceText } from "./words";
import { when } from "./when";

/** Who is behind the ids in an entry. nameNow: undefined for someone the app knows nothing of. */
export type Authors = {
  nameNow: (id: string) => string | undefined;
  author: (entry: Entry) => string;
  isAssistant: (entry: Entry) => boolean;
};

/** The place an entry is about ("" for anything else, or when it is not on the map now). */
function placeOf(entry: Entry) {
  const id = placeId(entry);
  return id && useApp.getState().places.has(id) ? id : "";
}
function placeId({ col, doc_id }: Entry) {
  if (col === "marks") return doc_id.slice(0, doc_id.lastIndexOf(".")); // a mark's id is <place>.<person>
  return col === "places" ? doc_id : "";
}

/** Whether this person may bring that version back (the rule is writeRefusal in lib/permissions.js). */
function mayRestore(entry: Entry, role: string) {
  const { col, action } = entry;
  if (!entry.restorable || action === "upload" || useApp.getState().status === "archived") return false;
  const isContent = col === "places" || (col === "trip" && entry.doc_id === "brief");
  if (!isContent) return role === "owner" && col !== "marks" && col !== "meet";
  if (role === "owner") return true;
  // (a deleted place: whoever took it away themselves)
  if (action === "delete") return mayEdit(role) && !placeOf(entry) && entry.who_id === useApp.getState().meId;
  return mayEdit(role) && (col === "trip" || !!placeOf(entry));
}

/** The trip's settings: one document, which the server has no name for. */
const isSettings = ({ col, doc_id }: Entry) => col === "trip" && doc_id === "config";

/** What was done, in English: t() translates it. */
function verbOf(entry: Entry) {
  const { col, action } = entry;
  if (isSettings(entry) && action === "create") return tk("changed"); // the first setting that was ever saved
  if (col !== "marks") return own(VERB, action) || tk("changed");
  return action === "delete" ? tk("no longer wants to go to") : tk("wants to go to");
}

/** What it was done to: the name it has now, or the one written down at the time. */
export function subjectOf(entry: Entry, nameNow: Authors["nameNow"]) {
  if (entry.col === "people") {
    if (entry.doc_id === "group") return tt("the group link");
    if (entry.doc_id === "all") return tt("everyone");
    return nameNow(entry.doc_id) || entry.name;
  }
  const place = useApp.getState().places.get(placeOf(entry));
  if (place) return field(place, "name");
  if (isSettings(entry)) return entry.action === "cleanup" ? tt("the trip") : tt("the trip’s settings");
  return entry.doc_id === "brief" ? tt("Trip info") : entry.name || entry.doc_id;
}

/** A value before or after a change, cut short when it is long. */
function shortValue(value: unknown) {
  if (value === null || value === undefined || value === "") return <i>{tt("empty")}</i>;
  if (value === true) return tt("yes");
  if (value === false) return tt("no");
  const text = String(value);
  return text.length > 140 ? text.slice(0, 140) + "…" : text;
}

/** The same, with names in place of ids for the fields that hold people. */
function valueOf(key: string, value: unknown, nameNow: Authors["nameNow"]) {
  const holdsPeople = (key === "for" || key === "guests") && Array.isArray(value);
  if (!holdsPeople) return shortValue(value);
  if (!value.length) return shortValue(null);
  return names(value.map((id) => nameNow(String(id)) || tt("someone no longer here")));
}

/** From one value to the other, in the direction one reads. Each value keeps its own order of letters and numbers. */
const FromTo = ({ before, after }: { before: ReactNode; after: ReactNode }) => (
  <>
    <bdi>{before}</bdi> {isRtl(lang()) ? "←" : "→"} <bdi>{after}</bdi>
  </>
);

const isText = (x: unknown) => typeof x === "string" || typeof x === "number";
/** A value in the way it can be read: a short list of words as these words. */
const readable = (value: unknown) => (Array.isArray(value) && value.every(isText) ? value.join(", ") : value);
/** A list or an object, also as the server writes down a long one: the start of its text as JSON (shorten in
 *  worker/trip/store.js). */
const isMany = (value: unknown) =>
  typeof value === "string" ? /^(\{"|\[["[{\d]).*…$/s.test(value) : typeof value === "object" && value !== null;
/** How many there are now, of settings that are lists. */
const COUNTED = ["categories", "filters", "ideas", "fields"];
/** That something with many parts changed. Its parts are for programs, not for reading. */
function updated(key: string, value: unknown) {
  if (!COUNTED.includes(key) || !value || typeof value !== "object") return tt("updated");
  const n = Object.keys(value).filter((part) => part !== "stay").length; // (stays aren't counted as a category)
  return tt("updated, {n} now", { n });
}

/** One field of a change: what it was, and what it became. */
function changeOf(key: string, was: unknown, is: unknown, nameNow: Authors["nameNow"]) {
  if (key === "tr" || key === "credits") return tt("updated"); // too long to show
  if (key === "lat" || key === "lng") return tt("updated"); // (numbers that say nothing to anyone)
  if (key === "img" || key === "imgs") return photosSaid(was, is);
  const holdsPeople = key === "for" || key === "guests"; // (their ids become names in valueOf)
  const [before, after] = holdsPeople ? [was, is] : [readable(was), readable(is)];
  if (!holdsPeople && (isMany(before) || isMany(after))) return updated(key, after);
  return <FromTo before={valueOf(key, before, nameNow)} after={valueOf(key, after, nameNow)} />;
}

const Note = ({ children }: { children: ReactNode }) => <p className="small anote">{children}</p>;

/** The line under some entries: which version came back, how many devices were signed out, the old name, the device, the
 *  role. */
function Notes({ entry: { action, col, changes } }: { entry: Entry }) {
  const t = useT();
  const restoredFrom = changes.restoredFrom?.[1];
  const newRole = String(changes.role?.[1]);
  const device = deviceText(changes.device?.[0]);
  return (
    <>
      {action === "restore" && typeof restoredFrom === "number" && (
        <Note>
          {t(changes.undeleted ? tk("Brought back as it was on {when}") : tk("Back to the version from {when}"), {
            when: when(restoredFrom),
          })}
        </Note>
      )}
      {action === "lockdown" && (
        <Note>{tn(Number(changes.devices?.[1]) || 0, "{n} device signed out", "{n} devices signed out")}</Note>
      )}
      {action === "rename" && (
        <Note>
          <FromTo before={String(changes.name?.[0])} after={String(changes.name?.[1])} />
        </Note>
      )}
      {col === "people" && action !== "update" && device && <Note>{t("Device: {d}", { d: device })}</Note>}
      {col === "people" && action !== "update" && !changes.device && changes.role && (
        <Note>{t("Now: {r}", { r: t(own(ACCESS, newRole) || newRole) })}</Note>
      )}
    </>
  );
}

/** What only the app itself needs, and what stands in Notes. */
const NOT_SHOWN = ["order", "by", "restoredFrom", "undeleted"];
/** What a change or a restore changed, field by field. Of something brought back that was deleted that would be all it has:
 *  Notes says it. */
function Changes({ entry, nameNow }: { entry: Entry; nameNow: Authors["nameNow"] }) {
  const t = useT();
  if ((entry.action !== "update" && entry.action !== "restore") || entry.col === "marks") return null;
  if (entry.changes?.undeleted) return null;
  const changes = Object.entries(entry.changes || {}).filter(([, change]) => Array.isArray(change)); // [before, after]
  const keys = changes.map(([key]) => key);
  /** Said once: by another one with the same name (the categories, the quick filters, the position), which comes with it. */
  const isSaid = (key: string) => {
    if (!isSettings(entry)) return key === "lng" && keys.includes("lat");
    return (key === "base" && keys.includes("categories")) || (key === "quick" && keys.includes("filters"));
  };
  const shown = changes.filter(([key]) => !NOT_SHOWN.includes(key) && !isSaid(key));
  if (!shown.length) return null;
  return (
    <ul>
      {shown.map(([key, [before, after]]) => (
        <li key={key}>
          <b>{isSettings(entry) ? settingName(key) : t(own(LABEL, key) || key)}</b>:{" "}
          {isSettings(entry) && (key === "base" || key === "quick")
            ? tt("updated") // its values are words of the app's own
            : changeOf(key, before, after, nameNow)}
        </li>
      ))}
    </ul>
  );
}

/** What can be done with this version: a button, or why there is none. */
function Restore({
  entry,
  subject,
  busy,
  onRestore,
}: {
  entry: Entry;
  subject: string;
  busy: boolean;
  onRestore: () => void;
}) {
  const t = useT();
  const offer = offerOf(entry, docOf(entry.col, entry.doc_id));
  if (offer === "is back") return <p className="small anote">{t("It’s back")}</p>;
  if (offer === "current") return <p className="small anote">{t("Current version")}</p>;
  const isDeleted = offer === "bring back";
  // In a list of the same buttons a screen reader has to hear which one this is. The name starts with the words on the
  // button, because that is what people say who control their phone by voice.
  const what = { name: subject, when: when(entry.at) };
  return (
    <button
      type="button"
      className="btn small-btn"
      disabled={busy}
      aria-label={
        isDeleted ? t("Bring it back: {name}, deleted {when}", what) : t("Restore this version: {name}, {when}", what)
      }
      onClick={onRestore}
    >
      <Icon n="undo" size={15} /> {isDeleted ? t("Bring it back") : t("Restore this version")}
    </button>
  );
}

/** One entry. busy: it is being restored now. */
export function EntryRow({
  entry,
  authors: { nameNow, author, isAssistant },
  role,
  busy,
  onRestore,
}: {
  entry: Entry;
  authors: Authors;
  role: string;
  busy: boolean;
  onRestore: () => void;
}) {
  const t = useT();
  const place = placeOf(entry);
  const subject = subjectOf(entry, nameNow);
  const color = () => {
    if (isAssistant(entry)) return ASSISTANT_COLOR;
    return entry.who_id ? personColor(entry.who_id) : undefined;
  };
  return (
    <article className="arow">
      <div className="atop">
        <span className="achip" style={{ background: color() }}>
          <bdi>{author(entry)}</bdi>
        </span>
        <span className="awhat">
          {t(verbOf(entry))}{" "}
          {entry.action !== "upload" &&
            entry.action !== "signin" &&
            (place ? (
              <button type="button" className="alink" onClick={() => useApp.getState().openDetail(place)}>
                <bdi>{subject}</bdi>
              </button>
            ) : (
              <b>
                <bdi>{subject}</bdi>
              </b>
            ))}
        </span>
        <time>{when(entry.at)}</time>
      </div>
      <Notes entry={entry} />
      <Changes entry={entry} nameNow={nameNow} />
      {mayRestore(entry, role) && <Restore entry={entry} subject={subject} busy={busy} onRestore={onRestore} />}
    </article>
  );
}
