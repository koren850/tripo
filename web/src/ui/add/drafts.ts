// What was typed in the form and not saved yet, kept on this phone per person and place ("" is the new one), so that a
// stray tap on the map, a call or a reload loses nothing. People who share a phone don't see or replace each other's. An
// edit keeps the place as it was when the edit began: only what the person changed since is sent, however much later.
import { local } from "../../data/here";
import { useApp } from "../../data/store";
import type { Place } from "../../lib/places";

/** start: the place as it was when the edit began. values: what the form holds. lang: the language of its texts (drafts of older versions have none). */
export type Draft<T> = { at: number; start: Place; values: T; lang?: string };
const keyOf = (id: string | null) => `${useApp.getState().meId || ""}|${id || ""}`;
const KEY = "drafts";
const KEEP_MS = 30 * 86_400_000;
const MOST = 8; // of one person
/** Every draft on this phone that is whole and not too old. */
function all(): Record<string, Draft<unknown>> {
  const isGood = (draft?: Draft<unknown>) => draft?.start && draft.values && Date.now() - draft.at < KEEP_MS;
  try {
    const stored = JSON.parse(local.get(KEY) || "{}");
    if (!stored || typeof stored !== "object") return {};
    return Object.fromEntries(
      Object.entries(stored as Record<string, Draft<unknown>>).filter(([, draft]) => isGood(draft)),
    );
  } catch {
    return {};
  }
}
/** What this person typed for a place and did not save. id null: a new place. */
export function draftOf<T>(id: string | null): Draft<T> | null {
  return (all()[keyOf(id)] as Draft<T> | undefined) || null;
}
/** Keep what was typed. The oldest drafts of this person make room. null: saved, or thrown away. */
export function keepDraft<T>(id: string | null, draft: Omit<Draft<T>, "at"> | null) {
  const key = keyOf(id);
  const mine = keyOf(null); // how the keys of this person's drafts begin
  const { [key]: _, ...others } = all();
  const list = Object.entries(others);
  const rest = [
    ...list.filter(([other]) => !other.startsWith(mine)),
    ...list
      .filter(([other]) => other.startsWith(mine))
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MOST - 1),
  ];
  const kept = Object.fromEntries(rest);
  if (draft) kept[key] = { ...draft, at: Date.now() };
  local.set(KEY, JSON.stringify(kept));
}
