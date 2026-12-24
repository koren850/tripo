// Saving settings from a form. A form remembers the version it started from and sends only what was changed in it. When
// someone else has changed the same setting meanwhile, nothing is overwritten: both are shown, and the person decides.
import { useEffect, useRef, useState } from "react";
import { useApp, useDraft } from "../../data/store";
import { rawTripDoc, saveTripConfig } from "../../data/sync";
import { useAsks } from "../../lib/unsaved";
import { t as tt, tk, useT } from "../../i18n";
import { changes, clashes, theirsAndMine, typedOn, type Data } from "./merge";

/** Settings as they were read, and which version that was. */
type Base = { data: Data; version: number };
/** Settings that only follow from a change (a new name ends the old one's translations), worked out from the settings that are
 *  saved now. When another owner has changed them meanwhile, that is no clash. */
type Follows = (now: Data) => Data;
const NAMES: Record<string, string> = {
  title: tk("Trip name"),
  city: tk("Place"),
  start: tk("First day"),
  end: tk("Last day"),
  tz: tk("Time zone"),
  center: tk("Centre of the map"),
  bounds: tk("Map area"),
  offline: tk("Offline map"),
  local: tk("Names in other languages"),
  travel: tk("Distances"),
  units: tk("Units"),
  idleDays: tk("Unused devices"),
  categories: tk("Categories"),
  filters: tk("Quick filters"),
  quick: tk("Quick filters"),
  ideas: tk("Search ideas"),
  fields: tk("Place fields"),
  mapStyle: tk("Map"),
  color: tk("Colour"),
  assistant: tk("What assistants may do"),
  base: tk("Categories"),
  preset: tk("Style"),
};

/** Someone else saved the same settings first: what was sent, what it was based on, and what is saved now. */
type Conflict = {
  body: Data;
  whole: boolean;
  all: boolean;
  follows?: Follows;
  base: Data;
  theirs: Base;
  keys: string[]; // the settings that both changed
};

/** Tell the app whether the open form holds edits, so that leaving it asks first. */
export function useUnsaved(unsaved: boolean) {
  useDraft(unsaved);
  useAsks(unsaved);
}

/** What a settings form holds. `sent()` just before a save; `answered(…)` shows what was saved, and keeps what was typed
 *  while that was on its way. */
export function useFields<F>(first: () => F) {
  const [f, setF] = useState(first);
  const now = useRef(f);
  const sent = useRef(f);
  now.current = f;
  return {
    f,
    setF,
    sent: () => {
      sent.current = now.current;
    },
    answered: (to: F) => {
      const next = typedOn(now.current, sent.current, to);
      setF(next);
      return next;
    },
  };
}

/** Why settings weren't saved, in words. detail: what the server says is wrong with them. */
function whyNotSaved({ code, detail }: { code?: string; detail?: string }) {
  if (code === "read_only") return tt("This trip is archived, so nothing can be changed.");
  if (code === "owner_only") return tt("Only an owner can change this. Check your passkey under People.");
  if (detail) return tt("Not saved: {why}", { why: detail });
  return navigator.onLine ? tt("That didn’t work. Try again.") : tt("Saving settings needs a connection.");
}

/** For a form of settings: save(patch) sends what was changed, and conflicts are asked about. */
export function useSave() {
  const [base, setBase] = useState<Base>(rawTripDoc);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  /** The saved settings, or null when they were not saved (the reason is then on the screen: <Trouble>).
   *  whole: the patch is all settings, not only the changed ones.
   *  all: these changes belong together (a template), so taking the other person's drops them all.
   *  from: the settings they are based on. follows: what the change brings along (Follows). */
  const save = async (
    patch: Data,
    {
      whole = false,
      all = false,
      from = base,
      follows,
    }: { whole?: boolean; all?: boolean; from?: Base; follows?: Follows } = {},
  ): Promise<Data | null> => {
    const { toast } = useApp.getState();
    const body = whole ? patch : changes(patch, from.data);
    if (!whole && !Object.keys(body).length) {
      toast(tt("No changes"));
      return from.data;
    }
    setBusy(true);
    setProblem(null);
    try {
      const saved = await saveTripConfig(
        follows ? { ...body, ...changes(follows(from.data), from.data) } : body,
        whole,
        from.version,
      );
      setBase({ data: saved.data, version: saved.version });
      setConflict(null);
      toast(tt("Saved"));
      return saved.data;
    } catch (e: any) {
      if (e.code === "conflict" && e.current?.data) {
        const theirs = { data: e.current.data, version: e.current.version };
        const keys = clashes(body, from.data, theirs.data, whole);
        if (follows && !keys.length) return await save(body, { whole, all, from: theirs, follows }); // only what follows was changed: worked out anew
        setConflict({ body, whole, all, follows, base: from.data, theirs, keys });
      } else setProblem(whyNotSaved(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return {
    data: base.data,
    busy,
    problem,
    conflict,
    save,
    setProblem,
    /** Save mine over theirs, or take theirs where both changed the same and keep the rest of mine in the form. */
    mine: () =>
      conflict
        ? save(conflict.body, {
            whole: conflict.whole,
            all: conflict.all,
            from: conflict.theirs,
            follows: conflict.follows,
          })
        : Promise.resolve(null),
    theirs: () => {
      if (!conflict) return null;
      const { body, base: was, theirs, keys, whole, all } = conflict;
      setBase(theirs);
      setConflict(null);
      return all ? theirs.data : theirsAndMine(body, was, theirs.data, keys, whole);
    },
  };
}
/** What useSave gives. */
export type Save = ReturnType<typeof useSave>;

/** A setting in a few words. null: it is too long to show (a list, an area). */
function short(value: unknown) {
  if (value === undefined || value === null || value === "") return tt("not set");
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}
/** The name of a setting. Some have the same one, because they are changed together. */
const nameOf = (key: string) => (NAMES[key] ? tt(NAMES[key]) : key);

/** Why it wasn't saved. s: what useSave gave. onData: the form shows these settings now; `over`: they were saved, in place of these. */
export function Trouble({ s, onData }: { s: Save; onData: (d: Data, over?: Data) => void }) {
  const t = useT();
  const { conflict } = s;
  const box = useRef<HTMLDivElement>(null);
  // First the decision: what is typed meanwhile would belong to neither version.
  useEffect(() => {
    const el = box.current;
    if (!conflict || !el) return;
    const rest = [...el.parentElement!.children].filter(
      (x): x is HTMLElement => x instanceof HTMLElement && x !== el && !x.matches("dialog"),
    );
    for (const x of rest) x.inert = true;
    el.focus();
    return () => {
      for (const x of rest) x.inert = false;
    };
  }, [conflict]);
  if (s.problem)
    return (
      <p className="small warn" role="alert">
        {s.problem}
      </p>
    );
  if (!conflict) return null;
  const names = [...new Set(conflict.keys.map(nameOf))];
  return (
    <div className="clash" role="alert" ref={box} tabIndex={-1}>
      <b>{t("Someone else changed this while you were editing")}</b>
      <ul>
        {names.map((name) => {
          const key = conflict.keys.find((k) => nameOf(k) === name)!;
          const mine = short(conflict.body[key]);
          const theirs = short(conflict.theirs.data[key]);
          return (
            <li key={name}>
              <b>{name}</b>
              {mine !== null && theirs !== null && <>: {t("yours “{a}”, theirs “{b}”", { a: mine, b: theirs })}</>}
            </li>
          );
        })}
      </ul>
      <p className="small">
        {conflict.all
          ? t("“Take theirs” drops all your changes on this screen.")
          : t("“Take theirs” drops your version of these. Your other changes stay here, to be saved.")}
      </p>
      <div className="row">
        <button
          type="button"
          className="btn small-btn primary"
          disabled={s.busy}
          onClick={async () => {
            const over = conflict.theirs.data;
            const saved = await s.mine();
            if (saved) onData(saved, over);
          }}
        >
          {t("Save mine")}
        </button>
        <button
          type="button"
          className="btn small-btn"
          disabled={s.busy}
          onClick={() => {
            const merged = s.theirs();
            if (merged) onData(merged);
          }}
        >
          {t("Take theirs")}
        </button>
      </div>
    </div>
  );
}
