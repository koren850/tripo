// Looking a place up for an assistant: names and addresses → positions, from the same free, shared service as the app's
// search (lib/photon.js). Easy on it: one question a second, and none for a minute after it says "not so fast".
import { BRAND } from "../lib/brand.js";
import { isBusy, photonUrl, placesFound } from "../lib/photon.js";

const SPACE_MS = 1000; // between two questions
const LONGEST_MS = 15_000; // to wait for a turn: a whole call of find_on_map fits, a pile of calls does not
const REST_MS = 60_000;
const WAIT_MS = 10_000;
// In memory, for all trips that this copy of the Worker looks after.
let nextAt = 0;
let restUntil = 0;

/**
 * Places with this name or address, the likeliest first.
 * @param {string} words @param {{near?: {lat: number, lng: number}, lang?: string, limit?: number, server?: string}} [o]
 * near: what is close to it comes first. server: the variable PHOTON_URL, for a site with a Photon of its own
 * @returns {Promise<{found: import("../lib/photon.js").Found[]} | {problem: "busy" | "failed"}>}
 */
export async function findPlaces(words, o = {}) {
  const wait = nextAt - Date.now();
  if (wait > LONGEST_MS) return { problem: "busy" }; // without taking a turn, so that the queue stays short
  nextAt = Math.max(nextAt, Date.now()) + SPACE_MS;
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  if (Date.now() < restUntil) return { problem: "busy" };
  const headers = { "User-Agent": `${BRAND.slug}/2.0 (+${BRAND.source})`, Accept: "application/json" };
  const ask = () =>
    fetch(photonUrl(words, { ...o, server: o.server || undefined }).href, {
      headers,
      signal: AbortSignal.timeout(WAIT_MS),
    });
  // A free service: now and then it drops a connection. Once more, then it counts as gone.
  const res = await ask()
    .catch(ask)
    .catch(() => null);
  if (!res?.ok) {
    await res?.body?.cancel().catch(() => {});
    if (!res || !isBusy(res.status)) return { problem: "failed" };
    restUntil = Date.now() + REST_MS;
    return { problem: "busy" };
  }
  const found = placesFound(await res.json().catch(() => null));
  return found ? { found } : { problem: "failed" };
}
