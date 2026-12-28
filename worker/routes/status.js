// POST status {status: "active" | "archived"} → {ok, status}: an owner archives the trip, or opens it again. Asks for the
// passkey. Deleting is the host's alone (worker/host/trips.js), who can also do this. The trip is the truth and is
// changed first; the Registry's copy, if it doesn't hear of it, is put right by the daily report.
import { fail } from "../../lib/schema.js";
import { answer, readBody, refuse } from "../http.js";
import { getMeta, setMeta } from "../trip/db.js";
import { ownerCheck } from "../trip/people.js";
import { logStatus } from "../trip/store.js";

/** @type {import("../../lib/schema.js").Handler} */
async function post(req, { db, actor, now, params, registry, broadcast }) {
  const status = (await readBody(req))?.status;
  const refused = ownerCheck(db, actor, now, { fresh: true });
  if (refused) return answer(refused);
  if (status !== "active" && status !== "archived") return refuse("invalid_argument", "status: active or archived");
  const was = getMeta(db, "status");
  if (was === "deleted") return refuse("trip_deleted"); // while the body was read
  if (getMeta(db, "importing")) return answer(fail("read_only", "an import into this trip has not finished"));
  if (was !== status) {
    db.tx(() => {
      setMeta(db, "status", status);
      logStatus(db, { actor, status, now });
    });
    broadcast({ type: "status", status });
  }
  await registry.ownerSetStatus(params.tripId, status).catch((e) => console.error(e));
  return answer({ ok: true, status });
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "POST status": post };
