// The trip as this phone keeps it: one record with every document, and beside it single documents that changed since that
// record was written. The big one is a megabyte or two for a large trip. An edit must be kept here before the outbox lets
// go of it (send.ts), so without the small ones 50 waiting edits meant writing it 50 times.
import { clear, entries, get, promisifyRequest, set, type UseStore } from "idb-keyval";
import type { Member } from "./store";

/** The fields of a document. */
export type Data = Record<string, unknown>;
/** A document of the trip: `col` says what it is (a place, a mark, the trip info…), `id` which one. */
export type Doc = { col: string; id: string; version: number; seq: number; deleted?: boolean; data: Data | null };
// One record, so that the documents and how far they go are always saved together. lang: of the translations in it.
export type Copy = { docs: Doc[]; seq: number; epoch: string; roster: Member[]; lang: string };
type Later = { epoch: string; doc: Doc };

const COPY = "copy";
const LATER = "doc:";
const EPOCH = "epoch"; // that of the big record, once more: to look at it without reading all of it
let idb: UseStore;
let whole = ""; // the epoch of the big record; "": there is none yet
let beside: IDBValidKey[] = []; // the small records that the next big one makes superfluous

/** Before anything else here: the database. */
export function openCopy(store: UseStore) {
  idb = store;
  whole = "";
  beside = [];
}

/** What is kept, the small records laid over the big one. rest: everything else in this database, by name. */
export async function loadCopy(): Promise<{ copy: Copy | null; rest: Map<IDBValidKey, unknown> }> {
  const rest = new Map(await entries<IDBValidKey, unknown>(idb));
  const copy = rest.get(COPY) as Copy | undefined;
  const later = [...rest].filter(([k]) => String(k).startsWith(LATER));
  beside = later.map(([k]) => k);
  if (!copy?.epoch || !Array.isArray(copy.docs)) return { copy: null, rest };
  whole = copy.epoch;
  const docs = new Map(copy.docs.map((d) => [`${d.col}/${d.id}`, d]));
  for (const [, v] of later) {
    const { epoch, doc } = v as Later;
    const k = `${doc.col}/${doc.id}`;
    const had = docs.get(k);
    if (epoch === copy.epoch && !(had && had.seq >= doc.seq)) docs.set(k, doc); // (seq counts within one epoch)
  }
  return { copy: { ...copy, docs: [...docs.values()] }, rest };
}

/** Keep everything. The small records written until now are in it, so they go, in the same transaction. */
export async function saveCopy(copy: Copy): Promise<void> {
  const gone = beside;
  beside = [];
  try {
    await idb("readwrite", (s) => {
      s.put(copy, COPY);
      s.put(copy.epoch, EPOCH);
      for (const k of gone) s.delete(k);
      return promisifyRequest(s.transaction);
    });
    whole = copy.epoch;
  } catch (e) {
    beside = [...gone, ...beside];
    throw e;
  }
}

/** Keep one document that changed. false: there is no big record to lay it over (another tab, which knows another epoch, may
 *  have written it since), so everything has to be saved. */
export async function saveDoc(epoch: string, doc: Doc): Promise<boolean> {
  if (whole !== epoch) return false;
  const key = `${LATER}${doc.col}/${doc.id}:${doc.seq}`; // (seq: another tab may keep another version of it)
  beside.push(key);
  await set(key, { epoch, doc } satisfies Later, idb);
  return (await get(EPOCH, idb)) === epoch;
}

/** The trip goes from this phone: everything in this database. */
export const clearCopy = () => clear(idb);
