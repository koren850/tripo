// The people of the trip, by id. Places, marks, pins and history hold person ids; names come from here, so renaming
// someone changes one row. An id that isn't in the roster (someone removed, an assistant) is not shown.
import { useApp } from "../data/store";
import type { Place } from "./places";

export type { Member } from "../data/store";

/** The people on the trip now. In a component use useRoster. */
export const roster = () => useApp.getState().roster;
/** Re-renders when someone joins, leaves or gets another name: call it wherever names are shown. */
export const useRoster = () => useApp((s) => s.roster);
/** Someone else is on the trip too. Until then the app shows nothing about people: no marks, meeting points or names. */
export const useGroup = () => useApp((s) => s.roster.length > 1);
/** The site's host looks at this trip without being one of its people (HOST in worker/trip/access-log.ts): with an owner's
 *  rights, but nothing here is about them. */
export const isVisitor = (id?: string | null) => id === "host";
export const useVisiting = () => useApp((s) => isVisitor(s.meId));
/** Up to this many people are named; of a larger group only how many. */
export const FEW = 5;
/** The id of the person signed in here. */
export const useMyId = () => useApp((s) => s.meId);

/** A person's name by id. undefined: not on the trip any more. */
export const nameOf = (id?: string | null) => roster().find((p) => p.id === id)?.name;
/** The ids of a list that are in the trip now, in the list's order. */
export const present = (ids: unknown): string[] =>
  Array.isArray(ids) ? ids.filter((id) => nameOf(id) !== undefined) : [];
/** The names for a list of ids, without those who left. */
export const namesOf = (ids: unknown) => present(ids).map((id) => nameOf(id)!);

/* ---------- what a role may do with places ---------- */
// (writeRefusal in lib/permissions.ts is the rule; this only decides which buttons show.)
/** Add and change places. */
export const mayEdit = (role: string) => role === "owner" || role === "editor";
/** Delete this place: an owner any, an editor one they added. (The server goes by its history, not by `by`.) */
export const useMayDelete = (p?: Place) =>
  useApp((s) => s.status !== "archived" && (s.role === "owner" || (mayEdit(s.role) && !!s.meId && p?.by === s.meId)));
/** Also a member: mark a place done, and write its notes. */
export const mayNote = (role: string) => mayEdit(role) || role === "member";
/** mayEdit() and mayNote(), for the person who uses the app. In an archived trip nobody changes anything, so it shows no buttons for it. */
export const useMayEdit = () => useApp((s) => s.status !== "archived" && mayEdit(s.role));
export const useMayNote = () => useApp((s) => s.status !== "archived" && mayNote(s.role));
