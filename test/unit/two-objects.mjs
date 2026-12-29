// For tests: a site with its Registry and its trips on node:sqlite, wired to each other as in Cloudflare, and a signed-in host.
import { memoryStorage } from "./workers-stub.mjs";
const { Registry } = await import("../../worker/registry.ts");
const { Trip } = await import("../../worker/trip/object.ts");

const SECRET = "x".repeat(24);
export const SITE = "https://trips.example";
/** A site whose host is signed in. site.lose(from, method): "there" (never arrives), "back" (done, but the answer is lost), or nothing. */
export async function install() {
  const trips = new Map();
  const storage = memoryStorage();
  const waiting = [];
  const site = {
    trips,
    lose: (_from, _method) => null,
    settle: async () => {
      while (waiting.length) await waiting.pop();
    },
  };
  const wire = (from, get) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          async (...args) => {
            const lost = site.lose(from, method);
            if (lost === "there") throw new Error("lost on the way there");
            const r = await get()[method](...args);
            if (lost === "back") throw new Error("lost on the way back");
            return r;
          },
      },
    );
  const env = {
    SETUP_SECRET: SECRET,
    REGISTRY: { idFromName: () => 1, get: () => wire("trip", () => site.reg) },
    TRIP: { idFromName: (n) => n, get: (n) => wire("registry", () => site.trip(n)) },
  };
  site.stores = new Map();
  site.trip = (name) => {
    if (!site.stores.has(name)) site.stores.set(name, memoryStorage());
    if (!trips.has(name))
      trips.set(
        name,
        new Trip(
          {
            storage: site.stores.get(name),
            id: { name },
            getWebSockets: () => [],
            setWebSocketAutoResponse() {},
            waitUntil: (p) => waiting.push(p),
          },
          env,
        ),
      );
    return trips.get(name);
  };
  /** The objects are asleep: whatever was only in memory is gone. */
  site.sleep = () => {
    trips.clear();
    site.reg = new Registry({ storage }, env);
  };
  site.sleep();
  const ask = async (method, path, body, headers = {}) => {
    const res = await site.reg.fetch(
      new Request(SITE + path, {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: res.status, cookie: res.headers.get("Set-Cookie"), ...(await res.json()) };
  };
  const Cookie = (await ask("POST", "/setup", { secret: SECRET })).cookie.split(";")[0];
  site.reg.db.run("UPDATE sessions SET passkey_at = ?, enroll = 0", Date.now());
  site.host = (method, path, body, op) =>
    ask(method, path, body, { Cookie, ...(op ? { "x-op-id": op } : {}) }).catch((e) => ({
      status: 503,
      error: String(e),
    }));
  site.make = (op, body = {}) => site.host("POST", "/api/trips", { name: "Lisbon", owner: "Anna", ...body }, op);
  site.made = () =>
    [...site.stores]
      .filter(([, s]) => s.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'meta'").toArray().length)
      .map(([id]) => id)
      .sort();
  site.listed = () =>
    site.reg
      .trips()
      .map((t) => t.id)
      .sort();
  return site;
}
