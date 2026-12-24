// GET activity?limit&who&doc&before&imports=1&kind=access|deleted|places|settings&q → the trip's history, newest first.
// Rows about people, invitations and sign-ins are the owner's: the others get the rest, and kind=access is refused.
import { activity } from "../trip/store.js";
import { refuse } from "./doc.js";
import { answer } from "./people.js";

const KINDS = ["access", "deleted", "places", "settings"];

/** @type {import("../../lib/schema.js").Handler} */
function get(req, { db, actor }) {
  const q = new URL(req.url).searchParams;
  const kind = /** @type {any} */ (q.get("kind")) || undefined;
  const owner = actor.role === "owner";
  if (kind && !KINDS.includes(kind)) return refuse("invalid_argument", `kind: one of ${KINDS.join(", ")}`);
  if (kind === "access" && !owner) return refuse("owner_only");
  const number = (k) => (/^\d{1,15}$/.test(q.get(k) || "") ? Number(q.get(k)) : undefined);
  return answer(
    activity(db, {
      limit: number("limit"),
      before: number("before"),
      who: q.get("who") || undefined,
      doc: q.get("doc") || undefined,
      withImports: q.get("imports") === "1",
      kind,
      q: q.get("q") || undefined,
      withAccess: owner,
    }),
  );
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET activity": get };
