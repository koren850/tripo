// The end of the trip on this device: the person signed out or was signed out, or the trip was deleted. Its copy goes;
// edits that were not sent yet stay, because they are nowhere else.
import { t } from "../i18n";
import { isVisitor } from "../lib/roster";
import { clearCopy } from "./copy";
import { wipeDeleted } from "./deleted-trips";
import { DEFAULT_CFG, tripTitle } from "../lib/trip";
import { hasTrips } from "../ui/home/remembered";
import { forget, HERE, leftHere, local, noteLeftTrip } from "./here";
import { disconnect } from "./live";
import { memory } from "./memory";
import { stopSending } from "./send";
import { useApp } from "./store";
import { stopCatchingUp, stopSaving } from "./sync";

/** Nothing of the trip is shown, fetched, sent or saved any more. */
function stop(state: { signedOut?: boolean; gone?: string; removed?: boolean; deleted?: boolean; error: string }) {
  const pending = memory.waiting.length;
  memory.over = true;
  stopCatchingUp();
  stopSaving();
  stopSending();
  disconnect();
  memory.docs.clear();
  memory.waiting = [];
  memory.adding = [];
  memory.seq = 0;
  memory.epoch = "";
  useApp.setState({
    ...state,
    pending,
    loaded: false,
    places: new Map(),
    marks: new Map(),
    comments: new Map(),
    looked: 0,
    meets: [],
    brief: null,
    live: false,
    online: [],
    onlineDevices: [],
    rejected: [],
    view: "list",
    sel: null,
    picking: null,
  });
}
/** What the trip is called, before it goes; "" when nothing of it has arrived yet. */
const nameHere = () => (tripTitle() === DEFAULT_CFG.title ? "" : tripTitle());
let ending: Promise<void> | undefined;
/** The server said so: in an answer, or on the socket, which may be sooner than the answer to signing out here. */
export const signedOut = () => (ending ??= endHere());
async function endHere() {
  if (memory.over) return;
  // Nobody was removed who signed out here or in another tab, or was only visiting as the site's admin.
  const byThemselves = memory.leaving || leftHere(useApp.getState().mySession) || isVisitor(useApp.getState().meId);
  stop({ signedOut: true, gone: nameHere(), removed: !byThemselves, error: t("You’re signed out") });
  // A tab that slept in the background hears of it late. If someone has signed in here since, in another tab, what is stored is
  // theirs by now.
  const mine = useApp.getState().mySession;
  const now = local.get("session");
  if (mine && now && mine !== now) {
    location.reload();
    return;
  }
  // Don't leave the trip on a device that no longer has access. Edits not sent yet stay (in their own database) and go
  // out after the same person signs in again.
  await clearCopy().catch(() => {});
  await forget(); // its name, address and settings too
}
/** The person signed out here (ui/people/ThisDevice.tsx), and the server has answered. Who has other trips on this device goes
 *  on to those; the page that stays for anyone else is Cover.tsx. */
export async function leftTrip() {
  await (ending ??= endHere());
  if (!hasTrips()) return;
  noteLeftTrip(useApp.getState().gone);
  location.replace("/#trips");
}
/** The trip was deleted, or the server knows no such trip any more. The copy goes; unsent edits stay for as long as the trip
 *  may be brought back (deleted-trips.ts). Other trips on this phone are not touched. */
export async function tripDeleted() {
  if (memory.over) return;
  stop({ deleted: true, gone: nameHere(), error: t("This trip was deleted") });
  await clearCopy().catch(() => {});
  await wipeDeleted(HERE.id);
}
/** Whether an answer ends this trip here; then it does. Only our own API's: a hotel's sign-in page also answers 401. */
export async function endsTrip(response: Response, body: { error?: unknown } | null): Promise<boolean> {
  if (response.status === 401 && body?.error === "unauthorized") await signedOut();
  else if (response.status === 410 && body?.error === "trip_deleted") await tripDeleted();
  else return false;
  return true;
}
