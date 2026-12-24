// The badge beside the handle of the drawer: whether edits wait to be sent, else whether the live connection is there, and
// who else is. When the server has refused an edit, the button "… not saved" (NotSaved.tsx) stands in its place.
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { NotSaved } from "./NotSaved";

/** The state of the connection, in a few words. */
function SyncBadge() {
  const t = useT();
  const pending = useApp((s) => s.pending);
  const live = useApp((s) => s.live);
  const online = useApp((s) => s.online);
  const me = useApp((s) => s.meId);
  const loaded = useApp((s) => s.loaded);
  const roster = useApp((s) => s.roster);
  const others = roster.filter((p) => p.id !== me && online.includes(p.id)).map((p) => p.name);
  if (pending)
    return (
      <div className="syncdot warn" role="status">
        <span>{navigator.onLine ? t("Saving…") : t("Offline: will sync")}</span>
      </div>
    );
  if (!loaded) return null;
  const connected = others.length ? t("{names} online", { names: others.join(", ") }) : t("Live");
  return (
    <div className={`livedot${live ? " on" : ""}`} role="status" title={live ? connected : t("Reconnecting")}>
      <i />
      <span>{live ? connected : t("Offline")}</span>
    </div>
  );
}

/** What stands beside the handle. (Behind "… not saved" the connection is still told to a screen reader.) */
export const Badge = () => (
  <>
    <NotSaved />
    <SyncBadge />
  </>
);
