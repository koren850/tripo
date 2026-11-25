// GET /api/activity?limit=&who=&doc=&before=<id>&imports=1
import { activity } from "../../lib/store.js";
export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const rows = await activity(env, { limit: q.get("limit"), who: q.get("who"), doc: q.get("doc"), before: q.get("before"), withImports: q.get("imports") === "1" });
  return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
}
