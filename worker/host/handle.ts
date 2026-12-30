// The host: whoever runs this install. Every request that reaches the Registry comes here (worker/registry.ts). This file
// finds the route and checks that the session is good enough for it; the routes themselves are beside it:
//   page.ts       GET /setup, the host's own page (its program: static/setup.js)
//   sign-in.ts    without a session: the setup secret, an "add this phone" code, a passkey alone
//   passkeys.ts   what this session may do, and the host's passkeys
//   trips.ts      the list of trips, making one, archiving and deleting, an owner's new invitation
//   visits.ts     opening a trip as the host, and joining one
//   assistants.ts assistants of the whole site and their addresses
//   sessions.ts   which device is signed in as the host, and signing one out
//   overview.ts   all trips in numbers, and one trip with its people
//   log.ts        what the host did: searching their log
//   activity.ts   what happens in all trips, with that log in one list, and finding a person by name
// What each takes and answers: docs/API.md, "Routes of the site". The rules: docs/CONTRACTS.md, "Signing in".
import type { Registry } from "../registry.ts";
import type { HostSession } from "./sessions.ts";
import { type DB, isFresh } from "../../lib/schema.ts";
import { readJson, refuse } from "../http.ts";
import { match, table } from "../router.ts";
import * as activity from "./activity.ts";
import * as assistants from "./assistants.ts";
import * as log from "./log.ts";
import * as overview from "./overview.ts";
import { page } from "./page.ts";
import * as passkeys from "./passkeys.ts";
import * as sessions from "./sessions.ts";
import * as signIn from "./sign-in.ts";
import * as trips from "./trips.ts";
import * as visits from "./visits.ts";

/** What a route of the host gets. currentSession: this device's session, read again each time (after a wait it may
 *  have ended). */
export type HostCtx = {
  registry: Registry;
  db: DB;
  now: number;
  params: Record<string, string>;
  body: any;
  currentSession: () => HostSession | null;
};
export type HostRoutes = Record<string, (req: Request, ctx: HostCtx) => Response | Promise<Response>>;

/** What a route needs: nothing, a host session, one with a checked passkey, one checked in the last minutes. */
const NEEDS = { nothing: 0, session: 1, passkey: 2, freshPasskey: 3 };
const needing = (need: number, routes: HostRoutes) =>
  Object.fromEntries(Object.entries(routes).map(([key, run]) => [key, { need, run }]));
/** Every route here with what it needs (NEEDS). */
export const ROUTES = table(
  needing(NEEDS.nothing, signIn.routes),
  needing(NEEDS.session, passkeys.sessionRoutes),
  needing(NEEDS.passkey, {
    ...passkeys.routes,
    ...sessions.routes,
    ...trips.routes,
    ...visits.routes,
    ...overview.routes,
    ...log.routes,
    ...activity.routes,
    ...assistants.routes,
  }),
  needing(NEEDS.freshPasskey, {
    ...passkeys.freshRoutes,
    ...trips.freshRoutes,
    ...visits.freshRoutes,
    ...assistants.freshRoutes,
  }),
);
const MAX_BODY = 20_000; // bytes

/** Any request to the Registry. */
export async function handle(req: Request, registry: Registry): Promise<Response> {
  const { pathname } = new URL(req.url);
  const { db } = registry;
  if (pathname === "/setup" && (req.method === "GET" || req.method === "HEAD"))
    return page(req, registry.vars.SETUP_SECRET || "", await signIn.isUsedUp(registry));
  const found = match(ROUTES, req.method, pathname.slice(1));
  if (!found) return refuse("not_found");
  if (found === "bad") return refuse("bad_path");
  const currentSession = await sessions.sessionReader(db, req);
  const { body, error } = await bodyOf(req);
  if (error) return error;

  // After the body: a request held open must not outlive the session it started with, or its passkey check.
  const now = Date.now();
  const { need, run } = found.handler;
  const session = currentSession();
  // "setup": nobody has made the first passkey, so the home page can say where that is done. (/setup shows it to anyone.)
  if (need >= NEEDS.session && !session)
    return refuse("unauthorized", passkeys.isUnclaimed(registry) ? "setup" : undefined);
  if (need >= NEEDS.passkey && !session!.passkey_at) return refuse("passkey_needed");
  if (need >= NEEDS.freshPasskey && !isFresh(session, now)) return refuse("passkey_needed");
  const isDue = sessions.touch(req, db, session, now);
  const res = await run(req, { registry, db, now, params: found.params, body, currentSession });
  if (isDue) sessions.renewCookie(req, res);
  return res;
}
/** The request's JSON, {} when it has none. */
async function bodyOf(req: Request): Promise<{ body?: any; error?: Response }> {
  const hasBody = req.method !== "GET" && (req.headers.get("Content-Length") ?? "1") !== "0" && req.body;
  return hasBody ? readJson(req, MAX_BODY) : { body: {} };
}
