// Assistants of the whole site (Claude, or any app that speaks MCP): each has one address, <site>/mcp/site~<secret>, with
// which it makes trips and works on them (worker/mcp/site.ts). For one trip alone, its owner connects an assistant there.
// By itself such an assistant sees only the trips it made; the host may let it work on every trip.
import type { HostRoutes } from "./handle.ts";
import type { Registry } from "../registry.ts";
import { type DB, siteToken } from "../../lib/schema.ts";
import { answer, refuse } from "../http.ts";
import { TOUCH_MS, randomText, sha256 } from "../tokens.ts";
import { getMeta, setMeta } from "../trip/db.ts";
import { tidyName } from "../trip/people.ts";

export type SiteAssistant = { id: string; name: string; all_trips: boolean; token_hash: string };

export const MAX_ASSISTANTS = 5;

/** For the host, with a checked passkey. */
export const routes: HostRoutes = {
  "GET api/assistants": (_req, { registry, db }) => {
    const made = registry.trips().filter((trip) => trip.status !== "deleted");
    return answer({
      assistants: db.all("SELECT id, name, created_at, last_used FROM tokens ORDER BY created_at, id").map((row) => ({
        ...row,
        all_trips: hasAllTrips(db, String(row.id)),
        trips: made.filter((trip) => trip.made_by === row.id).length,
      })),
    });
  },
  // Its trips stay, and so do the places it added.
  "DELETE api/assistants/:id": (_req, { registry, db, now, params: { id } }) => {
    const assistant = assistantOf(registry, id);
    if (!assistant) return refuse("not_found");
    db.run("DELETE FROM tokens WHERE id = ?", id);
    setAllTrips(db, id, false);
    registry.log(now, "assistant disconnected", assistant.name);
    return answer({ ok: true });
  },
};
/** Asks for the passkey again. */
export const freshRoutes: HostRoutes = {
  "POST api/assistants": async (
    _req,
    { registry, db, now, body: { name = "Claude", all_trips = false }, currentSession },
  ) => {
    const checked = tidyName(name, "assistant");
    if ("error" in checked) return answer(checked);
    if (typeof all_trips !== "boolean") return refuse("invalid_argument", "all_trips: true or false");
    const id = crypto.randomUUID();
    const { token, hash } = await newAddress();
    if (!currentSession()) return refuse("unauthorized"); // signed out while the secret was made
    const taken = db.all("SELECT name FROM tokens");
    if (taken.length >= MAX_ASSISTANTS) return refuse("invalid_argument", `at most ${MAX_ASSISTANTS} assistants`);
    if (taken.some((row) => String(row.name).toLowerCase() === checked.name.toLowerCase()))
      return refuse("exists", "another assistant has this name");
    db.run("INSERT INTO tokens (id, token_hash, name, created_at) VALUES (?, ?, ?, ?)", id, hash, checked.name, now);
    setAllTrips(db, id, all_trips);
    registry.log(now, "assistant connected", checked.name);
    return answer({ id, name: checked.name, token });
  },
  "PATCH api/assistants/:id": (_req, { registry, db, now, params: { id }, body: { all_trips } }) => {
    if (typeof all_trips !== "boolean") return refuse("invalid_argument", "all_trips: true or false");
    const assistant = assistantOf(registry, id);
    if (!assistant) return refuse("not_found");
    if (assistant.all_trips !== all_trips) {
      setAllTrips(db, id, all_trips);
      registry.log(now, all_trips ? "assistant may use every trip" : "assistant may use its own trips", assistant.name);
    }
    return answer({ ok: true, all_trips });
  },
  "POST api/assistants/:id/token": async (_req, { registry, db, now, params: { id }, currentSession }) => {
    const { token, hash } = await newAddress();
    if (!currentSession()) return refuse("unauthorized");
    const assistant = assistantOf(registry, id);
    if (!assistant) return refuse("not_found");
    db.run("UPDATE tokens SET token_hash = ?, last_used = NULL WHERE id = ?", hash, id);
    registry.log(now, "assistant's address renewed", assistant.name);
    return answer({ id, name: assistant.name, token });
  },
};

async function newAddress() {
  const secret = randomText();
  return { token: siteToken(secret), hash: await sha256(secret) };
}
/** Whether an assistant may work on every trip, not only on those it made: `all_trips:<its id>` in the Registry's
 *  meta. */
const hasAllTrips = (db: DB, id: string) => getMeta(db, ALL_TRIPS + id) !== null;
const setAllTrips = (db: DB, id: string, on: boolean) => setMeta(db, ALL_TRIPS + id, on ? 1 : null);
const ALL_TRIPS = "all_trips:";

function assistantBy(
  { db }: Registry,
  column: "id" | "token_hash",
  value: string,
): (SiteAssistant & { last_used: number | null }) | undefined {
  const row = db.all(`SELECT * FROM tokens WHERE ${column} = ?`, value)[0] as any;
  return row && { ...row, all_trips: hasAllTrips(db, row.id) };
}
const assistantOf = (registry: Registry, id: string) => assistantBy(registry, "id", id);

/** The assistant whose token has this hash. Notes now and then that its address is in use. */
export function assistantWith(registry: Registry, hash: string, now: number): SiteAssistant | undefined {
  const found = assistantBy(registry, "token_hash", hash);
  if (found && (found.last_used || 0) <= now - TOUCH_MS)
    registry.db.run("UPDATE tokens SET last_used = ? WHERE id = ?", now, found.id);
  return found;
}
/** Every address ends: whoever had access before has none now. */
export function endAssistants({ db }: Registry) {
  for (const { id } of db.all<{ id: string }>("SELECT id FROM tokens")) setAllTrips(db, id, false);
  db.run("DELETE FROM tokens");
}
