// The host's trips: making one, archiving, deleting, and giving one back to an owner who can't get in. A trip is two things,
// its own object (the truth) and its line in the Registry's list, and any call between them can get lost. The order of the
// steps here is chosen so that a repeated request puts it right (test/unit/life.test.mjs tries every order).
import type { HostCtx, HostRoutes } from "./handle.ts";
import type { Registry } from "../registry.ts";
import type { Start } from "../trip/site-assistant.ts";
import { type Failure, OP_ID, fail, okSlug } from "../../lib/schema.ts";
import { isObject } from "../../lib/util.ts";
import { answer, joinUrl, refuse } from "../http.ts";
import { tripObject } from "../router.ts";
import { askAgain, looks } from "./overview.ts";
import { lookOf } from "../trip/numbers.ts";
import { newToken, randomText, sha256 } from "../tokens.ts";

/** What a trip answers when it was made, or gives a new first invitation. */
type Made = Failure | { ok: true; expires_at: number };

const isFailure = (made: Made): made is Failure => "error" in made;

/** For the host, with a checked passkey. */
export const routes: HostRoutes = {
  "GET api/trips": (_req, { registry }) => {
    const known = looks(registry.db);
    return answer({ trips: registry.trips().map((trip) => ({ ...known[trip.id], ...trip })) });
  },
  "POST api/trips": createTrip,
  "PATCH api/trips/:id": (_req, ctx) =>
    ["active", "archived"].includes(ctx.body.status)
      ? setStatus(ctx, ctx.body.status)
      : refuse("invalid_argument", "status: active or archived"),
};
/** Asks for the passkey again. */
export const freshRoutes: HostRoutes = {
  "DELETE api/trips/:id": (_req, ctx) => setStatus(ctx, "deleted"),
  "POST api/trips/:id/owner-link": async (req, { registry, now, params: { id }, body: { person } }) => {
    if (person !== undefined && typeof person !== "string") return refuse("invalid_argument", "person: an owner's id");
    const trip = registry.trip(id);
    if (!trip) return refuse("not_found");
    const { token, hash } = await newToken(id);
    const link = await tripObject(registry.vars, id).ownerLink({ person, tokenHash: hash });
    if ("error" in link) return answer(link);
    askAgain(registry.db, id);
    registry.log(now, "owner's invitation made", `${trip.name}: ${link.person.name}`, id);
    return answer({ join: joinUrl(req, token), ...link });
  },
};

/** POST /api/trips: an empty trip with its settings, and an invitation for its first owner. */
async function createTrip(
  req: Request,
  { registry, now, body: { name, slug, owner = "Owner", lang, config = {} } }: HostCtx,
) {
  const title = typeof name === "string" ? name.trim() : "";
  if (!title || title.length > 60) return refuse("invalid_argument", "name: 1 to 60 characters");
  if (!isObject(config)) return refuse("invalid_argument", "config: the trip's settings");
  if (slug !== undefined && !okSlug(slug))
    return refuse("invalid_argument", "slug: 3 to 40 of a-z, 0-9 and -, and not a word the app uses");
  const opId = req.headers.get("x-op-id");
  if (opId !== null && !OP_ID.test(opId)) return refuse("invalid_argument", "x-op-id: 8 to 64 letters, digits, - or _");
  const id = await tripIdFrom(opId ?? randomText());
  const made = await makeTrip(registry, { id, title, slug, owner, lang, config, now });
  if ("error" in made) return answer(made);
  return answer({ id, slug: made.slug, join: joinUrl(req, made.token), expires_at: made.expires_at });
}

/**
 * Make a trip, or find it again: for the same id a repeated call answers with the trip it made and a new invitation for
 * its owner. A Failure "exists": the address is taken, or the trip is there and has its owner already.
 * @param o start: an assistant of the site makes it, and puts this into it
 * @returns token: the invitation's
 */
export async function makeTrip(
  registry: Registry,
  {
    id,
    title,
    slug,
    owner,
    lang,
    config,
    now,
    start,
  }: {
    id: string;
    title: string;
    slug?: string;
    owner: unknown;
    lang?: unknown;
    config: any;
    now: number;
    start?: Start;
  },
): Promise<{ slug: string; token: string; expires_at: number; isNew: boolean } | Failure> {
  const { token, hash } = await newToken(id);
  let before: string | undefined; // the trip that this address led to
  const wasListed = !!registry.trip(id);
  if (!wasListed) {
    // From here to `add` nothing waits, so two trips never get one address. Listed first: a trip nobody can find would stay for ever.
    if (slug !== undefined && registry.taken(slug)) return fail("exists", "another trip has this address");
    const address = slug ?? registry.freeSlug(config.city || title, config.start);
    before = registry.find(address)?.id;
    registry.add({ id, slug: address, name: title, now, madeBy: start?.assistant.id });
  }

  const create = () =>
    tripObject(registry.vars, id).create({ config: { ...config, title }, owner, lang, tokenHash: hash, start });
  // An answer that got lost doesn't say whether the trip was made: ask once more. When that fails too the trip stays
  // listed, so that this request repeated, or the host, finds it.
  let made: Made = await create().catch(create);
  const isNew = !isFailure(made);
  if (isNew) registry.setLook(id, lookOf(config));
  if (isFailure(made) && made.error !== "exists") {
    registry.forget(id, before); // nothing was made
    return made;
  }
  if (isFailure(made))
    made = await tripObject(registry.vars, id).firstLink({ tokenHash: hash }); // it was made before: a new invitation
  else if (start) registry.log(now, "assistant made a trip", `${title}: ${start.assistant.name}`, id);
  else registry.log(now, "trip created", title, id);
  if (isFailure(made)) {
    if (!wasListed && made.error === "trip_deleted") registry.forget(id, before); // in the trash or being erased: not back on the list
    return made;
  }
  const listed = registry.trip(id);
  if (!listed) {
    // the host deleted it meanwhile
    await tripObject(registry.vars, id).setStatus("deleted");
    return fail("trip_deleted");
  }
  return { slug: listed.slug, token, expires_at: made.expires_at, isNew };
}
/** 80 bits from the request's own id (random when it has none), so that a repeated request finds the trip it made. */
export const tripIdFrom = async (opId: string) => {
  const hash = await sha256(`trip:${opId}`);
  const byte = (i: number) => parseInt(hash.slice(2 * i, 2 * i + 2), 16);
  return Array.from({ length: 16 }, (_, i) => "abcdefghijklmnopqrstuvwxyz234567"[byte(i) % 32]).join("");
};

/** Change the trip first (it is the truth), then the copy here. */
async function setStatus({ registry, now, params: { id } }: HostCtx, status: string) {
  if (!registry.trip(id)) return refuse("not_found");
  const result = await tripObject(registry.vars, id).setStatus(status);
  const listed = registry.trip(id);
  if ("error" in result) {
    // Listed, but its making was cut off: there is nothing to keep.
    if (result.error === "not_found" && status === "deleted") {
      registry.forget(id);
      return answer({ ok: true });
    }
    return answer(result);
  }
  if (listed && (listed.status !== status || listed.deleted_at !== result.deleted_at)) {
    registry.setStatus(id, status, result.deleted_at);
    registry.log(now, `trip ${status}`, listed.name, id);
  }
  return answer({ ok: true, status });
}
