// History → "Undo many changes…", for the trip's owner: everything that one person or assistant changed since some time, or
// that everyone did. First it says what would happen, then it does it, and that can be taken back too. The rules:
// docs/CONTRACTS.md, "Undoing many changes".
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../data/store";
import { undoMany, type ManyUndone } from "../../data/sync";
import { field, names, t as tt, tn, useT } from "../../i18n";
import { count } from "../admin/numbers";
import { focusBack } from "../people/focus";
import { Pick, Wrong, useWork, withNames } from "../people/ui";

const DAY = 24;
const HOURS = [1, DAY, 3 * DAY, 7 * DAY, 30 * DAY];
const hoursText = (hours: number) =>
  hours < DAY
    ? tn(hours, "{n} hour", "{n} hours", { n: count(hours) })
    : tn(hours / DAY, "{n} day", "{n} days", { n: count(hours / DAY) });

let asked: string | null = null; // whose changes the history is opened for
/** Open the box with this person chosen, when the history is shown next. */
export const undoOf = (person: string) => {
  asked = person;
};
/** Whose changes it was opened for, once. */
export const takeAsked = () => {
  const person = asked;
  asked = null;
  return person;
};

/** What a document that stays is called now. */
function nameOfDoc({ col, id, name }: ManyUndone["stays"][number]) {
  if (col === "trip") return id === "brief" ? tt("Trip info") : tt("the trip’s settings");
  const place = col === "places" && useApp.getState().places.get(id);
  return place ? field(place, "name") : name || id;
}

/** What would happen, or did: a line for each kind. */
function Lines({ of: { changed, deleted, added, stay, stays } }: { of: ManyUndone }) {
  const more = stay - stays.length;
  const named = stays.map(nameOfDoc);
  return (
    <ul className="undolines">
      {deleted > 0 && (
        <li>{tn(deleted, "{n} deleted item comes back", "{n} deleted items come back", { n: count(deleted) })}</li>
      )}
      {changed > 0 && (
        <li>
          {tn(changed, "{n} item goes back to its earlier version", "{n} items go back to their earlier version", {
            n: count(changed),
          })}
        </li>
      )}
      {added > 0 && (
        <li>{tn(added, "{n} added item is removed", "{n} added items are removed", { n: count(added) })}</li>
      )}
      {stay > 0 && (
        <li>
          {withNames(tt("Stays as it is, because someone changed it later or its earlier version is gone: {names}"), {
            names: names(more > 0 ? [...named, tn(more, "{n} more", "{n} more")] : named),
          })}
        </li>
      )}
    </ul>
  );
}

const EVERYONE = "";
const NOBODY_YET = "?"; // (not an id)
/** people: whose changes can be chosen. who: chosen at first, "" for nobody yet: everyone's is never the start, because
 *  that is also what was meant. */
export function UndoMany({
  people,
  who: first,
  onDone,
  onClose,
}: {
  people: { id: string; name: string }[];
  who: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const me = useApp((s) => s.meId) || "";
  const [who, setWho] = useState(first || NOBODY_YET);
  const [hours, setHours] = useState(first ? 3 * DAY : DAY);
  const [plan, setPlan] = useState<ManyUndone | null>(null);
  const [done, setDone] = useState<ManyUndone | null>(null);
  const [undone, setUndone] = useState(false); // and taken back
  const { busy, problem, run } = useWork();
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef(0);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    if (done) return;
    const mine = ++question.current;
    setPlan(null);
    if (who === NOBODY_YET) return;
    run(() => undoMany.look(who, hours)).then((answer) => {
      if (mine === question.current) setPlan(answer);
    });
  }, [who, hours]);
  const close = () => {
    onClose();
    setTimeout(() => focusBack("undoMany"));
  };
  const doIt = async (whose: string, span: ManyUndone) => {
    const answer = await run(() => undoMany.run(whose, span));
    if (!answer) return null;
    onDone();
    title.current?.focus();
    return answer;
  };
  const n = plan ? plan.changed + plan.deleted + plan.added : 0;
  const nDone = done ? done.changed + done.deleted + done.added : 0;
  const heading = () => {
    if (undone) return t("Everything is as it was before");
    return done ? t("Undone") : t("Undo many changes");
  };
  return (
    <section className="rollbox" id="undoBox" aria-labelledby="undoTitle">
      <h3 id="undoTitle" tabIndex={-1} ref={title}>
        {heading()}
      </h3>
      {!done && (
        <>
          <p className="small">
            {t("For a list deleted by mistake, or changes nobody wanted. What people want to see stays marked.")}
          </p>
          <div className="pfields">
            <Pick
              id="undoWho"
              label={t("Changed by")}
              value={who}
              options={[
                ...(who === NOBODY_YET ? [[NOBODY_YET, t("Choose a person…")] as [string, string]] : []),
                ...people.map((p): [string, string] => [p.id, p.name]),
                [EVERYONE, t("Everyone")],
              ]}
              onChange={setWho}
            />
            <Pick
              id="undoHours"
              label={t("In the last")}
              value={hours}
              options={HOURS.map((h): [number, string] => [h, hoursText(h)])}
              onChange={setHours}
            />
          </div>
          <div role="status">
            {who !== NOBODY_YET && !plan && !problem && <p>{t("Loading…")}</p>}
            {plan && <Lines of={plan} />}
            {plan && who === EVERYONE && n > 0 && (
              <p>
                <b>{t("This undoes what everybody did, also what was meant.")}</b>
              </p>
            )}
            {plan && !n && (
              <p>
                {t("There is nothing to undo.")}{" "}
                {t(
                  "What was added and deleted again in this time isn’t counted: bring it back from its line in the history.",
                )}
              </p>
            )}
          </div>
        </>
      )}
      {done && !undone && <Lines of={done} />}
      <Wrong text={problem} />
      <div className="row">
        {!done && n > 0 && (
          <button
            type="button"
            className="btn small-btn primary"
            id="undoGo"
            disabled={busy}
            onClick={async () => setDone(await doIt(who, plan!))}
          >
            {t("Undo all of this")}
          </button>
        )}
        {done && !undone && nDone > 0 && (
          <button
            type="button"
            className="btn small-btn"
            id="undoBack"
            disabled={busy}
            onClick={async () => setUndone(!!(await doIt(me, done)))}
          >
            {t("Take it back")}
          </button>
        )}
        <button type="button" className="btn small-btn" id="undoClose" onClick={close}>
          {done ? t("Close") : t("Cancel")}
        </button>
      </div>
    </section>
  );
}
