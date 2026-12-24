// The people of the trip, by id. Places, marks, pins and history hold person ids; names come from here, so renaming
// someone changes one row. An id that isn't in the roster (someone removed, an assistant) is not shown.
import { useApp } from "../data/store";

/** Someone who is on the trip now. */
export type Member = { id: string; name: string };
// publish.ts publishes these two with the other data (GET docs: roster, me.id).
type Published = { roster?: Member[]; meId?: string | null };
const NOBODY: Member[] = [];
const rosterOf = (s: object) => (s as Published).roster ?? NOBODY;
const meOf = (s: object) => (s as Published).meId ?? null;

/** The people on the trip now. In a component use useRoster. */
export const roster = () => rosterOf(useApp.getState());
/** Re-renders when someone joins, leaves or gets another name: call it wherever names are shown. */
export const useRoster = () => useApp(rosterOf);
/** Someone else is on the trip too. Until then the app shows nothing about people: no marks, meeting points or names. */
export const useGroup = () => useApp((s) => rosterOf(s).length > 1);
/** Up to this many people are named; of a larger group only how many. */
export const FEW = 5;
/** The id of the person signed in here. */
export const useMyId = () => useApp(meOf);

/** A person's name by id. undefined: not on the trip any more. */
export const nameOf = (id?: string | null) => roster().find((p) => p.id === id)?.name;
/** The ids of a list that are in the trip now, in the list's order. */
export const present = (ids: unknown): string[] =>
  Array.isArray(ids) ? ids.filter((id) => nameOf(id) !== undefined) : [];
/** The names for a list of ids, without those who left. */
export const namesOf = (ids: unknown) => present(ids).map((id) => nameOf(id)!);

/* ---------- what a role may do with places ---------- */
// (canWrite in lib/schema.js is the rule; this only decides which buttons show.)
/** Add, change and delete places. */
export const mayEdit = (role: string) => role === "owner" || role === "editor";
/** Also a member: mark a place done, and write its notes. */
export const mayNote = (role: string) => mayEdit(role) || role === "member";
