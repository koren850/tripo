// What the outbox holds: an edit that waits, and one that the server refused.
export type Data = Record<string, unknown>;
/** One edit that waits to be sent. */
export type Op = {
  key: string;
  kind: "create" | "set" | "patch" | "delete" | "restore";
  col: string;
  id: string;
  body?: Data;
  at: number; // restore: takes back the delete before it; body: the place as this phone had it, only to show it meanwhile
  op: string; // x-op-id: the server does an edit once, however often it is sent
  who?: string; // the id of the person who made it: never sent under someone else's name
  base?: number; // the version its text started from (guarded texts only; 0: there was none yet), or CHANGED
  sent?: boolean; // a request for it has started: later edits no longer merge into it
  name?: string; // of its place, for the list "Not saved": the place may be deleted before this is sent
};
/** error: the server's, or "other_person" (another person is signed in on this device now), or "never_saved" (the place
 *  was never on the server). theirs, now: after a conflict, the text that is there and its version. */
export type Rejected = Op & { status: number; error: string; message?: string; theirs?: Data; now?: number };
/** As the base of an edit: someone else has changed its text since, so it is a conflict. */
export const CHANGED = -1;
/** Whether an edit is such a conflict already. */
export const changed = (o: Pick<Op, "base" | "col">) => o.base === CHANGED || (o.base === 0 && o.col !== "trip"); // (0: from an earlier version of the app; a place starts at 1)
/** An edit before it has its place in the queue. */
export type NewOp = Omit<Op, "key" | "op" | "sent"> & { op?: string };
