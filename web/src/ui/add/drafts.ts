// What was typed in the form and not saved yet, kept on this phone per person and place ("" is the new one), so that a
// stray tap on the map, a call or a reload loses nothing. People who share a phone don't see or replace each other's. An
// edit keeps the place as it was when
// the edit began: only what the person changed since is sent, however much later.
import { local } from "../../data/here";
import { useApp } from "../../data/store";
import type { Place } from "../../lib/places";

/** start: the place as it was when the edit began. values: what the form holds. lang: the language of its texts (drafts of older versions have none). */
export type Draft<T> = { at: number; start: Place; values: T; lang?: string };
const keyOf = (id: string | null) => `${useApp.getState().meId || ""}|${id || ""}`;
const KEY = "drafts";
const KEEP_MS = 30 * 86_400_000;
const MOST = 8; // of one person
function all(): Record<string, Draft<unknown>> {
  try {
    const d = JSON.parse(local.get(KEY) || "{}");
    return d && typeof d === "object"
      ? Object.fromEntries(
          Object.entries(d as Record<string, Draft<unknown>>).filter(
            ([, x]) => x?.start && x.values && Date.now() - x.at < KEEP_MS,
          ),
        )
      : {};
  } catch {
    return {};
  }
}
/** What this person typed for a place and did not save. id null: a new place. */
export function draftOf<T>(id: string | null): Draft<T> | null {
  return (all()[keyOf(id)] as Draft<T> | undefined) || null;
}
/** null: saved, or thrown away. */
export function keepDraft<T>(id: string | null, d: Omit<Draft<T>, "at"> | null) {
  const key = keyOf(id);
  const mine = keyOf(null);
  const { [key]: _, ...others } = all();
  const list = Object.entries(others);
  const rest = [
    ...list.filter(([k]) => !k.startsWith(mine)),
    ...list
      .filter(([k]) => k.startsWith(mine))
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MOST - 1),
  ];
  local.set(
    KEY,
    JSON.stringify(Object.fromEntries([...rest, ...(d ? [[key, { ...d, at: Date.now() }] as const] : [])])),
  );
}
