// Saving settings from a form. A form remembers the version it started from and sends only what was changed in it. When
// someone else has changed the same setting meanwhile, nothing is overwritten: both are shown, and the person decides.
import { useEffect, useRef, useState } from "react";
import { useApp, useDraft } from "../../data/store";
import { rawTripDoc, saveTripConfig } from "../../data/sync";
import { t as tt, tk, useT } from "../../i18n";
import { changes, clashes, theirsAndMine, typedOn, type Data } from "./merge";

type Base = { data: Data; version: number };
const NAMES: Record<string, string> = {
  title: tk("Trip name"), city: tk("Place"), start: tk("First day"), end: tk("Last day"), tz: tk("Time zone"), center: tk("Centre of the map"), bounds: tk("Map area"), offline: tk("Offline map"), local: tk("Names in other languages"),
  travel: tk("Distances"), units: tk("Units"), idleDays: tk("Unused devices"), categories: tk("Categories"), filters: tk("Quick filters"), quick: tk("Quick filters"), ideas: tk("Search ideas"), fields: tk("Place fields"), mapStyle: tk("Map"), color: tk("Colour"), assistant: tk("What assistants may do"),
  base: tk("Categories"), preset: tk("Style"),
};

/** Tell the app whether the open form holds edits, so that leaving it asks first (AdminView.tsx). */
export function useUnsaved(unsaved: boolean) {
  useDraft(unsaved);
  useEffect(() => { useApp.setState({ unsaved }); return () => useApp.setState({ unsaved: false, leaving: null }); }, [unsaved]);
}

/** What a settings form holds. `sent()` just before a save; `answered(…)` shows what was saved, and keeps what was typed
 *  while that was on its way. */
export function useFields<F>(first: () => F) {
  const [f, setF] = useState(first), now = useRef(f), sent = useRef(f);
  now.current = f;
  return { f, setF, sent: () => { sent.current = now.current; }, answered: (to: F) => { const next = typedOn(now.current, sent.current, to); setF(next); return next; } };
}

/** For a form of settings: save(patch) sends what was changed, and conflicts are asked about. */
export function useSave() {
  const [base, setBase] = useState<Base>(rawTripDoc), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ body: Data; whole: boolean; all: boolean; base: Data; theirs: Base; keys: string[] } | null>(null);
  /** The saved settings, or null when they were not saved (the reason is then on the screen: <Trouble>). */
  // all: these changes belong together (a template), so taking the other person's drops them all.
  const save = async (patch: Data, { whole = false, all = false, from = base }: { whole?: boolean; all?: boolean; from?: Base } = {}): Promise<Data | null> => {
    const { toast } = useApp.getState(), body = whole ? patch : changes(patch, from.data);
    if (!whole && !Object.keys(body).length) { toast(tt("No changes")); return from.data; }
    setBusy(true); setProblem(null);
    try {
      const r = await saveTripConfig(body, whole, from.version);
      setBase({ data: r.data, version: r.version }); setConflict(null);
      toast(tt("Saved"));
      return r.data;
    } catch (e: any) {
      if (e.code === "conflict" && e.current?.data) setConflict({ body, whole, all, base: from.data, theirs: { data: e.current.data, version: e.current.version }, keys: clashes(body, from.data, e.current.data, whole) });
      else setProblem(e.code === "read_only" ? tt("This trip is archived, so nothing can be changed.") : e.code === "owner_only" ? tt("Only an owner can change this. Check your passkey under People.") : e.detail ? tt("Not saved: {why}", { why: e.detail }) : navigator.onLine ? tt("That didn’t work. Try again.") : tt("Saving settings needs a connection."));
      return null;
    } finally { setBusy(false); }
  };
  return { data: base.data, busy, problem, conflict, save, setProblem,
    /** Save mine over theirs, or take theirs where both changed the same and keep the rest of mine in the form. */
    mine: () => (conflict ? save(conflict.body, { whole: conflict.whole, all: conflict.all, from: conflict.theirs }) : Promise.resolve(null)),
    theirs: () => {
      if (!conflict) return null;
      const { body, base: was, theirs, keys, whole, all } = conflict;
      setBase(theirs); setConflict(null);
      return all ? theirs.data : theirsAndMine(body, was, theirs.data, keys, whole);
    } };
}
/** What useSave gives. */
export type Save = ReturnType<typeof useSave>;

const short = (v: unknown) => (v === undefined || v === null || v === "" ? tt("not set") : typeof v === "string" || typeof v === "number" ? String(v) : null);
/** Why it wasn't saved. onData: the form shows these settings now; `over`: they were saved, in place of these. */
export function Trouble({ s, onData }: { s: Save; onData: (d: Data, over?: Data) => void }) {
  const t = useT(), c = s.conflict, box = useRef<HTMLDivElement>(null);
  // First the decision: what is typed meanwhile would belong to neither version.
  useEffect(() => {
    const el = box.current;
    if (!c || !el) return;
    const rest = [...el.parentElement!.children].filter((x): x is HTMLElement => x instanceof HTMLElement && x !== el && !x.matches("dialog"));
    for (const x of rest) x.inert = true;
    el.focus();
    return () => { for (const x of rest) x.inert = false; };
  }, [c]);
  if (s.problem) return <p className="small warn" role="alert">{s.problem}</p>;
  if (!c) return null;
  const names = [...new Set(c.keys.map((k) => (NAMES[k] ? t(NAMES[k]) : k)))];
  return (
    <div className="clash" role="alert" ref={box} tabIndex={-1}>
      <b>{t("Someone else changed this while you were editing")}</b>
      <ul>{names.map((n) => { const k = c.keys.find((x) => (NAMES[x] ? t(NAMES[x]) : x) === n)!, a = short(c.body[k]), b = short(c.theirs.data[k]); return <li key={n}><b>{n}</b>{a !== null && b !== null && <>: {t("yours “{a}”, theirs “{b}”", { a, b })}</>}</li>; })}</ul>
      <p className="small">{c.all ? t("“Take theirs” drops all your changes on this screen.") : t("“Take theirs” drops your version of these. Your other changes stay here, to be saved.")}</p>
      <div className="row"><button type="button" className="btn small-btn primary" disabled={s.busy} onClick={async () => { const over = c.theirs.data, d = await s.mine(); if (d) onData(d, over); }}>{t("Save mine")}</button>
        <button type="button" className="btn small-btn" disabled={s.busy} onClick={() => { const d = s.theirs(); if (d) onData(d); }}>{t("Take theirs")}</button></div>
    </div>
  );
}
