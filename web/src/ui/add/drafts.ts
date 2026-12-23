// What was typed in the form and not saved yet, kept on this phone per place ("" is the new one), so that a stray tap on the
// map, a call or a reload loses nothing. A draft belongs to the person who wrote it. An edit keeps the place as it was when
// the edit began: only what the person changed since is sent, however much later.
import { local } from "../../data/here";
import { useApp } from "../../data/store";
import type { Place } from "../../lib/places";

export type Draft<T> = { at: number; who: string | null; start: Place; values: T };
const KEY = "drafts", KEEP_MS = 30 * 86_400_000, MOST = 8;
function all(): Record<string, Draft<unknown>> {
  try {
    const d = JSON.parse(local.get(KEY) || "{}");
    return d && typeof d === "object" ? Object.fromEntries(Object.entries(d as Record<string, Draft<unknown>>).filter(([, x]) => x?.start && x.values && Date.now() - x.at < KEEP_MS)) : {};
  } catch { return {}; }
}
export function draftOf<T>(id: string | null): Draft<T> | null {
  const d = all()[id || ""];
  return d && d.who === useApp.getState().meId ? d as Draft<T> : null;
}
/** null: saved, or thrown away. */
export function keepDraft<T>(id: string | null, d: Pick<Draft<T>, "start" | "values"> | null) {
  const { [id || ""]: _, ...others } = all();
  const rest = Object.entries(others).sort(([, a], [, b]) => b.at - a.at).slice(0, MOST - 1);
  local.set(KEY, JSON.stringify(Object.fromEntries([...rest, ...(d ? [[id || "", { ...d, at: Date.now(), who: useApp.getState().meId }] as const] : [])])));
}
