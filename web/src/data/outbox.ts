// The offline outbox: edits waiting to be sent, one IndexedDB record each, and the edits the server refused (kept until
// the person retries or discards them). Each trip has a database, locks and a tab channel of its own, so an edit can never
// be sent to another trip, and signing out (which drops the copy of the trip) keeps them.
//
// The way of an edit: add() notes it in localStorage at once (outbox/journal.ts), then puts it into the queue
// (outbox/queue.ts), which is stored in the database (outbox/storage.ts). claim() gives the oldest one to the sender
// (send.ts), and sent() or reject() ends its wait. Edits of a text that two people may both be changing carry the version
// they started from (outbox/guarded.ts).
// Every read-and-write runs under a Web Lock, so two tabs (or a tab and the installed app) never overwrite each other.
//
// This file is what the rest of the app imports.
export { CHANGED, type Op, type Rejected } from "./outbox/op";
export { isKept } from "./outbox/journal";
export { openBox, sending } from "./outbox/storage";
export { guardedText, guards, keepBoth } from "./outbox/guarded";
export {
  add,
  addAll,
  cancelDelete,
  claim,
  discard,
  join,
  recover,
  reject,
  retry,
  sent,
  snapshot,
} from "./outbox/queue";
