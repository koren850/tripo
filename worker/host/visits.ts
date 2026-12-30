// The host and the trips they are not in. Two ways, and it is the host who chooses:
//   POST api/trips/:id/visit      look at a trip and manage it, without being one of its people. They don't see it.
//                                 {manage: true}: also where this device is in the trip as somebody who isn't an owner.
//   POST api/trips/:id/join-link  become one of its people, an owner whom everybody sees, with an invitation like anyone's.
// A visit is a session in the trip's own object (openHostVisit in worker/trip/sessions.ts), so everything there is asked
// and checked as for an owner. It ends by itself after some hours, and with the host's access: endVisits().
// The rules: docs/CONTRACTS.md, "The host in a trip".
import type { HostRoutes } from "./handle.ts";
import type { Registry } from "../registry.ts";
import { cookieName } from "../../lib/schema.ts";
import { answer, joinUrl, refuse } from "../http.ts";
import { tripObject } from "../router.ts";
import { newToken, setCookie } from "../tokens.ts";
import { askAgain } from "./overview.ts";
import { answerWithCookie } from "./sessions.ts";
import { signInRequest } from "./sign-in.ts";

/** For the host, with a checked passkey. */
export const routes: HostRoutes = {
  "POST api/trips/:id/visit": async (req, { registry, now, params: { id }, body: { manage }, currentSession }) => {
    const trip = registry.trip(id);
    if (!trip) return refuse("not_found");
    const { token, hash } = await newToken(id);
    const passkeyAt = currentSession()?.passkey_at;
    if (!passkeyAt) return refuse("unauthorized");
    const visit = await tripObject(registry.vars, id).hostVisit(signInRequest(req), {
      tokenHash: hash,
      passkeyAt,
      manage: manage === true,
    });
    if ("error" in visit) return answer(visit);
    if (!currentSession()) {
      // signed out as the host meanwhile, perhaps after that trip was asked to end its visits
      await tripObject(registry.vars, id).endHostVisits();
      return refuse("unauthorized");
    }
    askAgain(registry.db, id);
    const { as, isNew, inPlace } = visit;
    const result = { id, slug: trip.slug, as, ...(inPlace ? { inPlace } : {}) };
    if (!isNew) return answer(result);
    registry.log(now, "trip opened as the host", trip.name, id);
    return inPlace ? answer(result) : answerWithCookie(result, setCookie(cookieName(id), token));
  },
};
/** Asks for the passkey again. */
export const freshRoutes: HostRoutes = {
  "POST api/trips/:id/join-link": async (
    req,
    { registry, now, params: { id }, body: { name, lang }, currentSession },
  ) => {
    const trip = registry.trip(id);
    if (!trip) return refuse("not_found");
    const { token, hash } = await newToken(id);
    if (!currentSession()) return refuse("unauthorized");
    const link = await tripObject(registry.vars, id).hostJoins({ name, lang, tokenHash: hash });
    if ("error" in link) return answer(link);
    askAgain(registry.db, id);
    registry.log(now, "host joined a trip", `${trip.name}: ${link.person.name}`, id);
    return answer({ join: joinUrl(req, token), ...link });
  },
};

/**
 * End the host's visits in every trip, on all devices: when a passkey is removed or replaced, or the host signs out.
 * Also in the deleted ones, which may be brought back. One trip that can't be reached must not keep the others open;
 * its visits end by themselves (HOST_VISIT_MS).
 */
export function endVisits(registry: Registry) {
  registry.later(
    Promise.allSettled(registry.trips().map((trip) => tripObject(registry.vars, trip.id).endHostVisits())),
  );
}
