// GET activity?limit&who&doc&before&after&imports=1&kind=access|deleted|places|settings&q → the trip's history, newest first.
// Rows about people, invitations and sign-ins are the owner's: the others get the rest, and kind=access is refused.
import type { Ctx, Routes } from "../../lib/schema.ts";
import { answer, refuse } from "../http.ts";
import { HISTORY_KINDS, activity } from "../trip/store.ts";

const KINDS = Object.keys(HISTORY_KINDS);

function get(req: Request, { db, actor }: Ctx) {
  const query = new URL(req.url).searchParams;
  const kind = (query.get("kind") as any) || undefined;
  const isOwner = actor.role === "owner";
  if (kind && !KINDS.includes(kind)) return refuse("invalid_argument", `kind: one of ${KINDS.join(", ")}`);
  if (kind === "access" && !isOwner) return refuse("owner_only");
  const text = (name: string) => query.get(name) || undefined;
  const number = (name: string) => (/^\d{1,15}$/.test(query.get(name) || "") ? Number(query.get(name)) : undefined);
  return answer(
    activity(db, {
      limit: number("limit"),
      before: number("before"),
      after: number("after"),
      who: text("who"),
      doc: text("doc"),
      withImports: query.get("imports") === "1",
      kind,
      q: text("q"),
      withAccess: isOwner,
    }),
  );
}

export const routes: Routes = { "GET activity": get };
