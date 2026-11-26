// "Meet here" pins: anyone on the trip (viewers too) can drop one pin for everyone, where they are or anywhere on the map,
// with a short note. One per person (a new one replaces theirs); it disappears by itself after 1–12 hours.
// Stored as docs meet/<personId>, so it syncs live, works on phones that come back online later, and is in Activity.
// POST   /api/meet {lat, lng, note?, hours?}  → your pin
// DELETE /api/meet?id=<personId>             → remove a pin (your own; admins any)
import { writeDoc } from "../../lib/store.js";

const num = (v, max) => typeof v === "number" && isFinite(v) && Math.abs(v) <= max;
export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  if (!data.personId) return Response.json({ error: "forbidden" }, { status: 403 });
  const b = await request.json().catch(() => null);
  if (!b || !num(b.lat, 90) || !num(b.lng, 180)) return Response.json({ error: "invalid_argument", message: "lat, lng" }, { status: 400 });
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 80) : "";
  const hours = Number.isInteger(b.hours) && b.hours >= 1 && b.hours <= 12 ? b.hours : 3, at = Date.now();
  const doc = { name: `📍 ${data.user}`, by: data.user, lat: Math.round(b.lat * 1e6) / 1e6, lng: Math.round(b.lng * 1e6) / 1e6, at, until: at + hours * 3_600_000, ...(note ? { note } : {}) };
  const r = await writeDoc(env, data.user, "meet", data.personId, doc, "set", {}, { defer: (p) => ctx.waitUntil(p) });
  return Response.json(r.error ? r : { ok: true, id: data.personId, ...doc }, { status: r.status || 200 });
}
export async function onRequestDelete(ctx) {
  const { request, env, data } = ctx;
  const id = new URL(request.url).searchParams.get("id") || data.personId;
  if (!id || (id !== data.personId && data.role !== "owner")) return Response.json({ error: "forbidden" }, { status: 403 });
  const r = await writeDoc(env, data.user, "meet", id, null, "delete", {}, { defer: (p) => ctx.waitUntil(p) });
  return Response.json(r.error ? r : { ok: true }, { status: r.error ? r.status || 400 : 200 });
}
