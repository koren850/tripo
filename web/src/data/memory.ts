// What this page holds of the open trip while the app runs. sync.ts and its neighbours (publish.ts, send.ts, edits.ts,
// live.ts) all read and change it, so it is one object. What only one of those files needs is a variable of that file.
import type { Doc } from "./copy";
import type { Op } from "./outbox";

/** The open trip as the data files share it. The screens never read this: they get what publish.ts makes of it. */
export const memory = {
  /** Every document of the trip by its path (pathOf), as the server last told it. */
  docs: new Map<string, Doc>(),
  /** Everything up to this change is here. */
  seq: 0,
  /** Which "life" of the trip `seq` counts in. "": not known, or changed since: the next catch-up brings everything. */
  epoch: "",
  /** What waits to be sent: as last read from outbox.ts, plus `adding`. */
  waiting: [] as Op[],
  /** Edits made a moment ago, not in outbox.ts yet: re-reading it must not take them off the screen. */
  adding: [] as Op[],
  /** Signed out, or the trip was deleted: nothing is fetched, sent or saved any more. */
  over: false,
  /** This person is signing out here. The socket often says that the sign-in ended before the answer to that arrives. */
  leaving: false,
  /** Who was signed in last time may be out of date (someone else's invitation opened on this phone since): an edit that
   *  carries a person waits until the server has said who is signed in. */
  meConfirmed: false,
  /** The copy on this phone was looked for. Before that there is nothing to show. */
  copyRead: false,
  /** The catch-up that is running now. */
  pulling: null as Promise<void> | null,
};

/** The key of a document in `memory.docs`. */
export const pathOf = (col: string, id: string) => `${col}/${id}`;
/** A document as the server last told it, also one that is deleted. */
export const docOf = (col: string, id: string) => memory.docs.get(pathOf(col, id));
/** Whether two values hold the same. */
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
