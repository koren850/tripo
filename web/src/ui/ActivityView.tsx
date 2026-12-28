// Activity: every change by anyone (people and assistants), newest first, with what changed; any earlier version of a
// place or the trip info can be brought back. Entries hold person ids: people have the name they have now, and someone who is
// not here any more the one written down at the time. The parts are in activity/.
import { useEffect, useState } from "react";
import { isVisitor, nameOf, useRoster } from "../lib/roster";
import { useApp } from "../data/store";
import { markSecuritySeen, people, type Entry } from "../data/sync";
import { BackBtn } from "./detail/BackBtn";
import { Icon } from "./icons";
import { EntryRow, subjectOf, type Authors } from "./activity/EntryRow";
import { allEntries, csvOf, saveCsv } from "./activity/csv";
import { bringBack, undoChange } from "./activity/restore";
import { UndoMany, takeAsked } from "./activity/UndoMany";
import { useActivity } from "./activity/useActivity";
import { docOf } from "../data/memory";
import { isUndoable } from "./activity/versions";
import { KINDS } from "./activity/words";
import { t as tt, field, useT } from "../i18n";

/** The heading of the history. */
export function ActivityHead() {
  const t = useT();
  const doc = useApp((s) => s.actDoc);
  const name = useApp((s) => (s.actDoc && s.actDoc !== "brief" ? field(s.places.get(s.actDoc), "name") : null));
  const back = () => {
    if (!doc) return t("Places");
    return doc === "brief" ? t("Trip info") : name || t("Back");
  };
  return (
    <>
      <BackBtn label={back()} />
      <h2>{doc ? t("History") : t("Activity")}</h2>
    </>
  );
}

/** What was typed, once the person pauses. */
function useAfterPause(typed: string) {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed.trim()), 400);
    return () => clearTimeout(timer);
  }, [typed]);
  return settled;
}

type KnownPerson = { id: string; name: string; bot: boolean; gone: boolean };
/** The trip's people as only its owner gets them: with the assistants, and those who were removed. [] for everyone else. */
function useKnownPeople(owner: boolean) {
  const tick = useApp((s) => s.peopleTick);
  const [known, setKnown] = useState<KnownPerson[]>([]);
  useEffect(() => {
    if (owner)
      people
        .list()
        .then((list) =>
          setKnown(
            list.map((p) => ({
              id: p.id,
              name: p.name,
              bot: p.role === "assistant" || p.role === "claude",
              gone: !!p.revoked_at,
            })),
          ),
        )
        .catch(() => {});
  }, [owner, tick]);
  return known;
}

/** The names behind the ids: as the owner knows them, else as everyone does. */
function authorsFrom(known: KnownPerson[]): Authors {
  const nameNow = (id: string) => known.find((p) => p.id === id)?.name ?? nameOf(id);
  return {
    nameNow,
    author: (entry) => {
      if (isVisitor(entry.who_id)) return tt("The site’s admin");
      return (entry.who_id && nameNow(entry.who_id)) || entry.who;
    },
    isAssistant: (entry) => known.some((p) => p.id === entry.who_id && p.bot),
  };
}

/** So many names fit as buttons before they fill the screen. */
const MOST_BUTTONS = 7;
/** Whose changes to show: a button for each person, or a list to choose from in a large group. */
function PersonFilter({
  who,
  people: everybody,
  onChoose,
}: {
  who: string;
  people: { id: string; name: string }[];
  onChoose: (id: string) => void;
}) {
  const t = useT();
  const choices = [{ id: "", name: t("Everyone") }, ...everybody];
  if (everybody.length > MOST_BUTTONS)
    return (
      <select
        className="asearch"
        value={who}
        aria-label={t("Filter by person")}
        onChange={(e) => onChoose(e.target.value)}
      >
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    );
  return (
    <nav className="seg wide" aria-label={t("Filter by person")}>
      {choices.map(({ id, name }) => (
        <button type="button" key={id} aria-pressed={who === id} onClick={() => onChoose(id)}>
          <bdi>{name}</bdi>
        </button>
      ))}
    </nav>
  );
}

/** Kinds of entries that say nothing to somebody who isn't an owner. */
const OWNERS_KINDS = ["access", "settings"];

/** The history of the trip, or of one place. */
export default function ActivityBody() {
  const t = useT();
  const doc = useApp((s) => s.actDoc);
  const kind = useApp((s) => s.actKind);
  const role = useApp((s) => s.role);
  const owner = role === "owner";
  const [who, setWho] = useState("");
  const [typed, setTyped] = useState("");
  const [restoring, setRestoring] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  // Folded, unless something is filtered already (the badge for refused sign-ins leads here with one).
  const [filtering, setFiltering] = useState(!!kind);
  const filtersOn = [who, kind, typed.trim()].filter(Boolean).length;
  const [asking, setAsking] = useState(false); // for older rows
  const [undoFor, setUndoFor] = useState(() => (doc ? null : takeAsked())); // "Undo many changes…" is open, for this person
  const archived = useApp((s) => s.status === "archived");
  const q = useAfterPause(typed);
  const roster = useRoster();
  const { rows, more, error, load } = useActivity({ who, doc, kind, q });
  const known = useKnownPeople(owner);
  const authors = authorsFrom(known);
  const toast = useApp.getState().toast;
  // Who the filter offers: the people of the trip and, for its owner, the assistants.
  const filterBy = known.length ? known.filter((p) => !p.gone) : roster;

  const restore = async (entry: Entry) => {
    setRestoring(entry.id);
    const isUndo = isUndoable(entry, docOf(entry.col, entry.doc_id));
    await (isUndo ? undoChange : bringBack)(entry, subjectOf(entry, authors.nameNow), rows || []);
    setRestoring(null);
    load();
  };
  // The owner looking at sign-ins and refused devices: the alert badge is cleared.
  useEffect(() => {
    if (owner && rows && (kind === "access" || !kind) && !who && !q) markSecuritySeen(rows[0]?.id);
  }, [owner, rows, kind, who, q]);
  const older = async () => {
    setAsking(true);
    await load(rows?.at(-1)?.id);
    setAsking(false);
  };
  /** Everything matching the filters, as a CSV file (owner). */
  const exportCsv = async () => {
    setExporting(true);
    await saveAll();
    setExporting(false);
  };
  const saveAll = async () => {
    let entries: Entry[];
    try {
      entries = await allEntries({ who, kind: kind || undefined, q: q || undefined });
    } catch {
      toast(t("That didn’t work. Try again."));
      return;
    }
    saveCsv(csvOf(entries, authors.author));
  };

  return (
    <div className="activity">
      {!doc && (
        <div className="afilters">
          <div className="row">
            <button
              type="button"
              className="btn"
              id="actFilter"
              aria-expanded={filtering}
              aria-controls={filtering ? "actFilters" : undefined}
              onClick={() => setFiltering(!filtering)}
            >
              <Icon n="filter" size={18} sw={2.2} />
              {filtersOn ? t("Filters ({n} on)", { n: String(filtersOn) }) : t("Filters")}
            </button>
            {owner && !archived && undoFor === null && (
              <button type="button" className="btn" id="undoMany" onClick={() => setUndoFor(who)}>
                <Icon n="undo" size={18} /> {t("Undo many changes…")}
              </button>
            )}
            {owner && (
              <button type="button" className="btn" disabled={exporting} onClick={exportCsv}>
                {exporting ? t("Collecting…") : t("Export")}
              </button>
            )}
          </div>
          {owner && undoFor !== null && (
            <UndoMany people={known} who={undoFor} onDone={() => load()} onClose={() => setUndoFor(null)} />
          )}
          {filtering && (
            <div className="afilters" id="actFilters">
              <input
                type="search"
                className="asearch"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={t("Search the history…")}
                aria-label={t("Search the history…")}
              />
              <nav className="seg wide" aria-label={t("Filter by kind")}>
                {KINDS.filter(([key]) => owner || !OWNERS_KINDS.includes(key)).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={kind === key}
                    onClick={() => useApp.setState({ actKind: key })}
                  >
                    {t(label)}
                  </button>
                ))}
              </nav>
              {filterBy.length > 1 && <PersonFilter who={who} people={filterBy} onChoose={setWho} />}
            </div>
          )}
        </div>
      )}
      {error && <div className="status">{error}</div>}
      {rows && !rows.length && (
        <div className="empty">{q ? t("Nothing matches “{q}”.", { q }) : t("No changes yet.")}</div>
      )}
      {rows?.map((entry) => (
        <EntryRow
          key={entry.id}
          entry={entry}
          authors={authors}
          role={role}
          busy={restoring === entry.id}
          onRestore={() => restore(entry)}
        />
      ))}
      {rows && more && (
        <button type="button" className="btn older" disabled={asking} onClick={older}>
          {asking ? t("Loading…") : t("Older")}
        </button>
      )}
      {!rows && !error && <div className="status">{t("Loading…")}</div>}
    </div>
  );
}
