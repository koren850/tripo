// Saving settings from a form. A form remembers the version it started from and sends only what was changed in it. When
// someone else has changed the same setting meanwhile, nothing is overwritten: both are shown, and the person decides.
import { useState } from "react";
import { useApp } from "../../data/store";
import { rawTripDoc, saveTripConfig } from "../../data/sync";
import { t as tt, tk, useT } from "../../i18n";

type Data = Record<string, unknown>;
type Base = { data: Data; version: number };
const NAMES: Record<string, string> = {
  title: tk("Trip name"), city: tk("Place"), start: tk("First day"), end: tk("Last day"), tz: tk("Time zone"), center: tk("Centre of the map"), bounds: tk("Map area"), offline: tk("Offline map"), local: tk("Names in other languages"),
  travel: tk("Distances"), units: tk("Units"), idleDays: tk("Unused devices"), categories: tk("Categories"), filters: tk("Quick filters"), quick: tk("Quick filters"), ideas: tk("Search ideas"), fields: tk("Place fields"), mapStyle: tk("Map"), color: tk("Colour"), assistant: tk("What assistants may do"),
  base: tk("Categories"), preset: tk("Style"),
};
const norm = (v: unknown) => JSON.stringify(v ?? null);
/** Only what differs from the settings the form started from. */
export const changes = (patch: Data, was: Data): Data => Object.fromEntries(Object.entries(patch).filter(([k, v]) => norm(v) !== norm(was[k])));
/** The settings that both sides changed, for showing them side by side. */
export const clashes = (mine: Data, base: Data, theirs: Data, whole = false) =>
  Object.keys(whole ? { ...base, ...theirs, ...mine } : mine).filter((k) => !["updatedAt", "updatedBy"].includes(k) && norm(base[k]) !== norm(theirs[k]) && norm(mine[k]) !== norm(theirs[k]));

export function useSave() {
  const [base, setBase] = useState<Base>(rawTripDoc), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ body: Data; whole: boolean; theirs: Base; keys: string[] } | null>(null);
  /** The saved settings, or null when they were not saved (the reason is then on the screen: <Trouble>). */
  const save = async (patch: Data, { whole = false, from = base }: { whole?: boolean; from?: Base } = {}): Promise<Data | null> => {
    const { toast } = useApp.getState(), body = whole ? patch : changes(patch, from.data);
    if (!whole && !Object.keys(body).length) { toast(tt("No changes")); return from.data; }
    setBusy(true); setProblem(null);
    try {
      const r = await saveTripConfig(body, whole, from.version);
      setBase({ data: r.data, version: r.version }); setConflict(null);
      toast(tt("Saved"));
      return r.data;
    } catch (e: any) {
      if (e.code === "conflict" && e.current?.data) setConflict({ body, whole, theirs: { data: e.current.data, version: e.current.version }, keys: clashes(body, from.data, e.current.data, whole) });
      else setProblem(e.code === "read_only" ? tt("This trip is archived, so nothing can be changed.") : e.code === "owner_only" ? tt("Only an owner can change this. Check your passkey under People.") : e.detail ? tt("Not saved: {why}", { why: e.detail }) : navigator.onLine ? tt("That didn’t work. Try again.") : tt("Saving settings needs a connection."));
      return null;
    } finally { setBusy(false); }
  };
  return { data: base.data, busy, problem, conflict, save, setProblem,
    /** Save mine over theirs, or take theirs. */
    mine: () => (conflict ? save(conflict.body, { whole: conflict.whole, from: conflict.theirs }) : Promise.resolve(null)),
    theirs: () => { if (!conflict) return null; setBase(conflict.theirs); setConflict(null); return conflict.theirs.data; } };
}
export type Save = ReturnType<typeof useSave>;

const short = (v: unknown) => (v === undefined || v === null || v === "" ? tt("not set") : typeof v === "string" || typeof v === "number" ? String(v) : null);
/** Why it wasn't saved. onData: the form shows these settings now. */
export function Trouble({ s, onData }: { s: Save; onData: (d: Data) => void }) {
  const t = useT(), c = s.conflict;
  if (s.problem) return <p className="small warn" role="alert">{s.problem}</p>;
  if (!c) return null;
  const names = [...new Set(c.keys.map((k) => (NAMES[k] ? t(NAMES[k]) : k)))];
  return (
    <div className="clash" role="alert">
      <b>{t("Someone else changed this while you were editing")}</b>
      <ul>{names.map((n) => { const k = c.keys.find((x) => (NAMES[x] ? t(NAMES[x]) : x) === n)!, a = short(c.body[k]), b = short(c.theirs.data[k]); return <li key={n}><b>{n}</b>{a !== null && b !== null && <>: {t("yours “{a}”, theirs “{b}”", { a, b })}</>}</li>; })}</ul>
      <div className="row"><button type="button" className="btn small-btn primary" disabled={s.busy} onClick={async () => { const d = await s.mine(); if (d) onData(d); }}>{t("Save mine")}</button>
        <button type="button" className="btn small-btn" disabled={s.busy} onClick={() => { const d = s.theirs(); if (d) onData(d); }}>{t("Take theirs")}</button></div>
    </div>
  );
}
