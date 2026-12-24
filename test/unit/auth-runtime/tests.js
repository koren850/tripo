// Runs auth.test.mjs inside a Durable Object, on its own SQLite (for auth-runtime.mjs only).
import { DurableObject } from "cloudflare:workers";
import { REGISTRY_SQL, TABLES_SQL } from "../../../lib/schema.js";
import { doDb } from "../../../worker/trip/db.js";
import { createTrip } from "../../../worker/trip/migrations.js";
import { tests } from "./node-test.js";
import "../auth.test.mjs";

/** The object's storage, emptied for each new "database"; the Registry's tables go beside the trip's. */
const testDb = (storage) => (sql) => {
  const db = doDb(storage);
  if (sql) {
    for (const s of sql) db.run(s);
    return db;
  }
  for (const s of [...TABLES_SQL, ...REGISTRY_SQL]) {
    const t = /CREATE TABLE IF NOT EXISTS (\w+)/.exec(s);
    if (t) db.run(`DROP TABLE IF EXISTS ${t[1]}`);
  }
  createTrip(db);
  return db;
};
export class Tests extends DurableObject {
  async run() {
    /** @type {any} */ (globalThis).runtimeDb = testDb(this.ctx.storage);
    const failed = [];
    for (const { name, fn } of tests)
      try {
        await fn();
      } catch (e) {
        failed.push(`${name}: ${e.stack || e}`);
      }
    return { run: tests.length, failed };
  }
}
export default { fetch: async (req, env) => Response.json(await env.TESTS.get(env.TESTS.idFromName("tests")).run()) };
