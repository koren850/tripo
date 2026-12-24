// A database of the browser, for idb-keyval's get, set and the rest: like its own createStore, but it lets go of the
// database when someone wants to delete it (a deleted trip, in this tab or another), and opens it again when it is used
// after that. A database that one tab holds on to can't be deleted, and until it is, nobody can open it any more.
import type { UseStore } from "idb-keyval";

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
  return (mode, use) => get().then((d) => use(d.transaction(name, mode).objectStore(name)));
}
