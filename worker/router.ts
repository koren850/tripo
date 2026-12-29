// Finds who answers: the object of a trip or of the site, and in it the handler for a method and path. Used for a trip's
// API (worker/trip/object.ts) and the host's (worker/host/handle.ts).
import type { Env } from "./index.ts";

/** The object of a trip. (any: TypeScript gives up on the types of calls between objects.) */
export const tripObject = (env: Pick<Env, "TRIP">, tripId: string): any => env.TRIP.get(env.TRIP.idFromName(tripId));
/** The one object that knows all trips. */
export const registryObject = (env: Pick<Env, "REGISTRY">) => env.REGISTRY.get(env.REGISTRY.idFromName("registry"));

/** {"PATCH doc/:col/:id": handler} → a list to search, most exact first: people/x before people/:id. */
export const table = <H>(...modules: Record<string, H>[]) =>
  modules
    .flatMap((module) => Object.entries(module))
    .map(([key, handler]) => {
      const [method, path] = key.split(" ");
      return { key, method, parts: path.split("/"), handler };
    })
    .sort((a, b) => a.parts.filter(isName).length - b.parts.filter(isName).length);
/** Whether a part of a route's path stands for any value, like :id. */
const isName = (part: string) => part[0] === ":";

/** The route for a method and path: its key ("PATCH doc/:col/:id"), its handler and its decoded parameters; null:
 *  none; "bad": not a well-formed path. */
export function match<H>(
  routes: { key: string; method: string; parts: string[]; handler: H }[],
  method: string,
  path: string,
): { key: string; handler: H; params: Record<string, string> } | null | "bad" {
  let sent;
  try {
    sent = path.split("/").map(decodeURIComponent);
  } catch {
    return "bad";
  }
  const fits = (part: string, i: number) => (isName(part) ? sent[i] !== "" : part === sent[i]);
  const route = routes.find((r) => r.method === method && r.parts.length === sent.length && r.parts.every(fits));
  if (!route) return null;
  const named = route.parts.flatMap((part, i) => (isName(part) ? [[part.slice(1), sent[i]]] : []));
  return { key: route.key, handler: route.handler, params: Object.fromEntries(named) };
}
