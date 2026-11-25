// GET /api/admin/stats (owner only) → the numbers for the owner's Stats screen: per person (devices, last active, changes),
// the places (done, wishlist, booking), changes per day (last 14 days), and storage (database size of the free 500 MB).
// Cloudflare's daily request count isn't visible from inside the app: the Cloudflare dashboard shows it.
export async function onRequestGet({ env, data }) {
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  const since = Date.now() - 14 * 86_400_000;
  const [people, edits, places, cats, days, media, size] = await env.DB.batch([
    env.DB.prepare(`SELECT p.id, p.name, p.role, p.max_devices, COUNT(s.id) devices, MAX(s.last_seen) last_active
      FROM people p LEFT JOIN sessions s ON s.person_id = p.id AND s.revoked_at IS NULL
      WHERE p.revoked_at IS NULL GROUP BY p.id ORDER BY p.created_at`),
    env.DB.prepare(`SELECT who, COUNT(*) changes, SUM(action = 'create') added, SUM(action = 'delete') deleted, MAX(at) last
      FROM activity WHERE col IN ('places', 'trip', 'i18n') AND action NOT IN ('import') GROUP BY who`),
    env.DB.prepare(`SELECT COUNT(*) total,
      SUM(json_extract(data, '$.done') = 1) done, SUM(json_extract(data, '$.must') = 1) must,
      SUM(json_extract(data, '$.book') = 1 AND COALESCE(json_extract(data, '$.booked'), 0) != 1) to_book,
      SUM(json_extract(data, '$.booked') = 1) booked, SUM(json_extract(data, '$.by') = 'claude') claude,
      SUM(json_extract(data, '$.img') IS NOT NULL) photos
      FROM docs WHERE col = 'places' AND deleted = 0 AND COALESCE(json_extract(data, '$.cat'), '') != 'stay'`),
    env.DB.prepare(`SELECT json_extract(data, '$.cat') cat, COUNT(*) n, SUM(json_extract(data, '$.done') = 1) done
      FROM docs WHERE col = 'places' AND deleted = 0 GROUP BY cat ORDER BY n DESC`),
    env.DB.prepare(`SELECT date(at / 1000, 'unixepoch') day, COUNT(*) changes, SUM(action = 'signin') signins, SUM(action = 'blocked') blocked
      FROM activity WHERE at > ?1 AND action != 'import' GROUP BY day ORDER BY day`).bind(since),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM blobs) photos, (SELECT COUNT(*) FROM tiles) tiles`),
    env.DB.prepare("SELECT 1"),
  ]);
  return Response.json({
    people: people.results, edits: edits.results, places: places.results[0], cats: cats.results, days: days.results,
    media: media.results[0], dbBytes: size.meta?.size_after ?? null, dbLimit: 500 * 1024 * 1024,
  }, { headers: { "Cache-Control": "no-store" } });
}
