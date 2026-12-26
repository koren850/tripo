// A database of the browser, for idb-keyval's get, set and the rest: like its own createStore, but it lets go of the
// database when someone wants to delete it (a deleted trip, in this tab or another), and opens it again when it is used
// after that. A database that one tab holds on to can't be deleted, and until it is, nobody can open it any more.
import type { UseStore } from "idb-keyval";

/** Whether this phone has a database with this name, without making one. No answer within 5 seconds (another tab holds on to
 *  one that is being deleted): no. */
export async function hasDb(name: string): Promise<boolean> {
  if ("databases" in indexedDB) return (await indexedDB.databases()).some((d) => d.name === name);
  // Firefox before 126 can't list them. Opening one that isn't there begins to make it: that is taken back.
  return new Promise((yes) => {
    setTimeout(() => yes(false), 5000);
    const q: IDBOpenDBRequest = (indexedDB as IDBFactory).open(name);
    q.onupgradeneeded = () => q.transaction!.abort();
    q.onerror = () => yes(false);
    q.onsuccess = () => {
      q.result.close();
      yes(true);
    };
  });
}

/** One store in a database of its own, made when it is first used. */
export function storeOf(db: string, name: string): UseStore {
  let open: Promise<IDBDatabase> | undefined;
  const get = () =>
    (open ??= new Promise<IDBDatabase>((yes, no) => {
      const q = indexedDB.open(db);
      const drop = () => {
        open = undefined;
      };
      q.onupgradeneeded = () => {
        q.result.createObjectStore(name);
      };
      q.onerror = () => {
        drop();
        no(q.error);
      };
      q.onsuccess = () => {
        const d = q.result;
        d.onclose = drop; // (Safari sometimes closes one by itself)
        d.onversionchange = () => {
          drop();
          d.close(); // (after what it is doing now)
        };
        yes(d);
      };
    }));
  return (mode, use) =>
    get().then((d) => {
      let transaction: IDBTransaction;
      try {
        transaction = d.transaction(name, mode);
      } catch (e) {
        if ((e as Error)?.name !== "InvalidStateError") throw e;
        open = undefined; // it is closed, and nobody said so (Safari, after the app was in the background)
        return get().then((again) => use(again.transaction(name, mode).objectStore(name)));
      }
      return use(transaction.objectStore(name));
    });
}
