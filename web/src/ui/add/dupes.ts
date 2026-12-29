// Is this place on the map already? By name and position together: two branches of one café are two places, and so are two
// shops in one building, also when a list gives the whole building one point.
import { distanceM } from "../../../../lib/geo.ts";
import { hasPos, type Place } from "../../lib/places";

type Known = { id: string; name: string; at: { lat: number; lng: number } | null; words: string[] };
/** A place to compare with those that are there. */
export type Candidate = { name: string; lat?: number | null; lng?: number | null };
const norm = (s?: string) =>
  (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
const SAME_NAME_M = 300;
const ALIKE_M = 60;
const SAME_SPOT_M = 2;

const known = (id: string, p: Candidate & { tr?: Place["tr"] }): Known => ({
  id,
  name: p.name,
  at: hasPos(p as Place) ? { lat: p.lat!, lng: p.lng! } : null,
  words: [...new Set([p.name, ...Object.values(p.tr || {}).map((x) => x?.name)].map(norm).filter(Boolean))],
});
/** Only a point: no name, or its coordinates for one. */
const nameless = (k: Known) => !k.words.length || /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(k.name.trim());
/** Whether two are the same place: on one spot when one has no name; otherwise by their names, which must match more
 *  closely the further apart they are. */
function same(a: Known, b: Known) {
  const m = a.at && b.at ? distanceM(a.at, b.at) : null;
  if (m !== null && m <= SAME_SPOT_M && (nameless(a) || nameless(b))) return true;
  if (a.words.some((x) => b.words.includes(x))) return m === null || m <= SAME_NAME_M;
  return (
    m !== null &&
    m <= ALIKE_M &&
    a.words.some((x) => b.words.some((y) => Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))))
  );
}
/** Finds the place that is the same as the one asked about. add(): one more to compare with (the file's earlier ones). */
export function finder(places: Iterable<[string, Place]>) {
  const all = [...places].map(([id, p]) => known(id, p));
  return {
    find: (c: Candidate, except?: string | null) => {
      const k = known("", c);
      return all.find((x) => x.id !== except && same(k, x)) || null;
    },
    /** Another place at the very same point. */
    beside: (c: Candidate) => {
      const k = known("", c);
      return (k.at && all.find((x) => x.at && distanceM(k.at!, x.at) <= SAME_SPOT_M)) || null;
    },
    add: (id: string, c: Candidate) => {
      all.push(known(id, c));
    },
  };
}
