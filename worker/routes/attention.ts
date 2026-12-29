// GET attention → what the trip's owner should look at (worker/trip/attention.ts). For the top of the settings.
import type { Ctx, Handler, Routes } from "../../lib/schema.ts";
import { answer, refuse } from "../http.ts";
import { attentionOf } from "../trip/attention.ts";

const get: Handler = (_req: Request, { db, actor, now }: Ctx) =>
  actor.role === "owner" ? answer(attentionOf(db, actor, now)) : refuse("owner_only");

export const routes: Routes = { "GET attention": get };
