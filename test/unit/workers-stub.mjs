// Lets node load files that import "cloudflare:workers": the base class of the objects, and nothing more. Import it first,
// then load those files with await import(…).
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { sqliteDb } from "../../worker/trip/db.ts";

registerHooks({
  resolve: (name, ctx, next) =>
    name === "cloudflare:workers"
      ? {
          url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
          shortCircuit: true,
        }
      : next(name, ctx),
});
Object.assign(globalThis, { WebSocketRequestResponsePair: class {} });

/** The storage of one object, in memory. did: a list that gets "erased". */
export function memoryStorage(did = []) {
  const inner = sqliteDb(new DatabaseSync(":memory:"));
  const storage = {
    sql: { exec: (sql, ...args) => ({ toArray: () => inner.all(sql, ...args) }) },
    transactionSync: (fn) => inner.tx(fn),
    alarm: null,
    setAlarm: async (at) => {
      storage.alarm = at;
    },
    getAlarm: async () => storage.alarm,
    deleteAll: async () => {
      did.push("erased");
      storage.alarm = null;
      for (const { name } of inner.all(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      ))
        inner.run(`DROP TABLE ${name}`);
    },
  };
  return storage;
}
