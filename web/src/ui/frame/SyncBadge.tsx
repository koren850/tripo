// The badge beside the handle of the drawer: whether edits wait to be sent, else whether the live connection is there, and
// who else is. When the server has refused an edit, the button "… not saved" (NotSaved.tsx) stands in its place.
// It speaks only of what lasts: a connection that is being made, and an edit that is sent within a second, say nothing.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { NotSaved } from "./NotSaved";

/** So long the first connection may take before the badge says "Offline"… */
const CONNECTING_MS = 4000;
/** …and an edit before it says "Saving…", and before it says that the server can't be reached. */
const QUIET_MS = 1000;
const FAILING_MS = 8000;

/** Whether this has gone on for so long. since: what it is; another one starts anew. null: nothing goes on. */
function useLasts(since: unknown, ms: number) {
  const [lasted, setLasted] = useState<unknown>(null);
  useEffect(() => {
    if (since === null) return;
    const timer = setTimeout(setLasted, ms, since);
    return () => {
      clearTimeout(timer);
      setLasted(null);
    };
  }, [since, ms]);
  return since !== null && lasted === since;
}
/** A number for the edits that wait now; another one as soon as one of them has been sent. null: none waits. */
function useWaiting(pending: number) {
  const wait = useRef({ pending: 0, turn: 0 });
  const was = wait.current;
  if (pending !== was.pending)
    wait.current = { pending, turn: !was.pending || pending < was.pending ? was.turn + 1 : was.turn };
  return pending ? wait.current.turn : null;
}

/** Edits wait: why, in a few words. */
function Unsent({ failing }: { failing: boolean }) {
  const t = useT();
  // (the server takes edits only when an import is over, or when the owner has used the passkey: that is no failure)
  const held = useApp((s) => s.importing || (s.role === "viewer" && !!s.passkey));
  const unkept = useApp((s) => s.unkept);
  const why = () => {
    if (unkept) return t("Not sent yet: keep this page open");
    if (!navigator.onLine) return t("Offline: will sync");
    return failing && !held ? t("Can’t reach the server. Saved on this device.") : t("Saving…");
  };
  return (
    <div className="syncdot warn" role="status">
      <span>{why()}</span>
    </div>
  );
}

/** The live connection: who else is there (the server says so only while a screen
 *  shows people), or that there is none. When all is well and nobody else is here, only a screen
 *  reader is told (and the tests: .livedot.on). */
function Live() {
  const t = useT();
  const live = useApp((s) => s.live);
  const lost = useApp((s) => s.lost);
  const online = useApp((s) => s.online);
  const me = useApp((s) => s.meId);
  const roster = useApp((s) => s.roster);
  const others = roster.filter((p) => p.id !== me && online.includes(p.id)).map((p) => p.name);
  const late = useLasts(live || lost ? null : "connecting", CONNECTING_MS);
  if (!live && !lost && !late) return null;
  const connected = others.length ? t("{names} online", { names: others.join(", ") }) : t("Live");
  const look = live ? ` on${others.length ? "" : " quiet"}` : "";
  return (
    <div className={`livedot${look}`} role="status" title={live ? connected : t("Reconnecting")}>
      <i />
      <span>{live ? connected : t("Offline")}</span>
    </div>
  );
}

/** The state of the connection, in a few words. */
function SyncBadge() {
  const pending = useApp((s) => s.pending);
  const loaded = useApp((s) => s.loaded);
  const waiting = useWaiting(pending);
  const lasts = useLasts(waiting === null ? null : "waiting", QUIET_MS);
  const failing = useLasts(waiting, FAILING_MS);
  if (pending && (lasts || !navigator.onLine)) return <Unsent failing={failing} />;
  if (!loaded) return null;
  return (
    <>
      <Live />
      {/* for the tests, and nobody else: an edit is on its way */}
      {pending > 0 && <div className="syncdot warn" hidden />}
    </>
  );
}

/** What stands beside the handle. (Behind "… not saved" the connection is still told to a screen reader.) */
export const Badge = () => (
  <>
    <NotSaved />
    <SyncBadge />
  </>
);
