// From a file's places to what is saved, without a screen: which are on the map already, which category each group gets, the
// documents, and which import a place came from. An import marks its places in their ids ("imp-<import>-<n>-<how many>"), so the
// whole of it can be taken back later, on any phone, also after a restart.
import { checkWrite, placeContext } from "../../../../lib/schema.ts";
import type { Imported } from "../../lib/importers";
import { hasPos, type Place } from "../../lib/places";
import { finder } from "./dupes";
import { adder } from "./formValues";
import { guessCat } from "./guess";

/** twin: the place on the map it looks the same as; again: it is in the file twice;
 *  beside: another place on the map at the very same point (still ticked). */
export type Row = {
  n: number;
  p: Imported;
  twin: { id: string; name: string } | null;
  again: boolean;
  beside: string;
  on: boolean;
};
/** The category and sub-category that a group of the file gets. */
export type Cat = { cat: string; sub: string };
export const GROUPS = 12; // more folders or types than this are one group

/** What would happen with each place of the file. One that is here already is switched off. */
export function plan(found: Imported[], places: Map<string, Place>, other: string) {
  const here = finder(places);
  const file = finder([]);
  const rows: Row[] = found.map((p, n) => {
    const twin = here.find(p);
    const again = !twin && !!file.find(p);
    file.add(String(n), p);
    return {
      n,
      p,
      twin: twin && { id: twin.id, name: twin.name },
      again,
      beside: (!twin && here.beside(p)?.name) || "",
      on: !twin && !again,
    };
  });
  // The file's folders or types, the biggest first, each with the category that seems to fit.
  const count = new Map<string, number>();
  for (const { group = "" } of found) count.set(group, (count.get(group) || 0) + 1);
  const names = [...count.keys()]
    .filter(Boolean)
    .sort((a, b) => count.get(b)! - count.get(a)!)
    .slice(0, GROUPS);
  const cats: Record<string, Cat> = { "": { cat: other, sub: "" } };
  for (const g of names) cats[g] = guessCat(g) || { cat: other, sub: "" };
  return { rows, cats, count };
}
/** The group a place is shown under: its own, or "" when it has none or there were too many. */
export const groupOf = (p: Imported, cats: Record<string, Cat>) =>
  p.group && Object.hasOwn(cats, p.group) ? p.group : "";

/** The id of one import, for the ids of its places. */
export const newImport = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const FROM = /^imp-([a-z0-9]{10})-\d+-(\d+)$/;
/** The documents, each checked as the server will. config: the trip's settings as stored. by: the person who imports. */
export function toSave(
  rows: Row[],
  cats: Record<string, Cat>,
  {
    batch,
    note,
    lang,
    config,
    by,
    at = Date.now(),
  }: {
    batch: string;
    note: string;
    lang: string;
    config: Record<string, unknown>;
    by: string | null;
    at?: number;
  },
): [string, Record<string, unknown>][] {
  const ctx = placeContext(config);
  const list = rows.flatMap(({ p, n }): [string, Record<string, unknown>][] => {
    const { cat, sub } = cats[groupOf(p, cats)];
    const id = `imp-${batch}-${n + 1}`;
    const body: Record<string, unknown> = {
      name: p.name,
      cat,
      ...(sub ? { sub } : {}),
      ...(hasPos(p as Place) ? { lat: p.lat, lng: p.lng } : {}),
      address: p.address,
      about: p.about,
      notes: p.notes,
      gmaps: p.gmaps,
      ...(p.url ? { links: [{ url: p.url }] } : {}),
      ...(cat === "stay" ? { status: "ok" } : { status: "check", note }),
      ...(lang === "en" ? {} : { srcLang: lang }),
      order: at + n,
      by: adder(by) || undefined,
    };
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    return checkWrite("places", id, "create", body, ctx).error ? [] : [[id, body]];
  });
  return list.map(([id, body]) => [`${id}-${list.length}`, body]);
}
/** The imports whose places are (partly) still on the map, the latest first.
 *  of: how many it had. Fewer are here when some were deleted, or are still being sent by the phone that added them. */
export function imports(places: Map<string, Place>) {
  const by = new Map<string, { batch: string; of: number; ids: string[]; names: string[]; at: number }>();
  for (const [id, p] of places) {
    const [, batch, of] = FROM.exec(id) || [];
    if (!batch) continue;
    const b = by.get(batch) || { batch, of: Number(of), ids: [], names: [], at: Infinity };
    b.ids.push(id);
    b.names.push(p.name);
    b.at = Math.min(b.at, p.order ?? Infinity);
    by.set(batch, b);
  }
  return [...by.values()].sort((a, b) => b.at - a.at);
}
