// The app's frame: the map, the bottom sheet with the current screen (list, place, form, trip info, people, activity),
// the phone's back button, a sync badge and the "Not saved" list. Screens used less often load on demand.
import { Component, lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { inside, useApp } from "./data/store";
import { db, refresh } from "./data/sync";
import { HERE } from "./data/here";
import type { Rejected } from "./data/outbox";
import { VisibleContext, useComputeVisible } from "./lib/visible";
import { stepBack, useBackStep } from "./lib/nav";
import MapView from "./map/MapView";
import Sheet from "./ui/Sheet";
import { Tripo } from "./ui/Tripo";
import { BackBtn, DetailBody, DetailHead, Fab, ListBody, ListHead, TopBar } from "./ui/views";
import { UndoBar } from "./ui/detail/Undo";
import { usePlaceLink } from "./lib/placelink";
import { Leaving } from "./ui/Leaving";
import { TripBody, TripHead } from "./ui/TripView";
import { GetIn } from "./ui/people/GetIn";
import { PasskeyPrompt } from "./ui/people/Passkeys";
import { t, tk, tn, useT } from "./i18n";

// Rarely used screens load on demand, so the first paint on a phone only needs the map and the list.
const FormHead = lazy(() => import("./ui/PlaceForm").then((m) => ({ default: m.FormHead })));
const FormBody = lazy(() => import("./ui/PlaceForm"));
const ActivityHead = lazy(() => import("./ui/ActivityView").then((m) => ({ default: m.ActivityHead })));
const ActivityBody = lazy(() => import("./ui/ActivityView"));
const PeopleHead = lazy(() => import("./ui/PeopleView").then((m) => ({ default: m.PeopleHead })));
const PeopleBody = lazy(() => import("./ui/PeopleView"));
const AdminHead = lazy(() => import("./ui/AdminView").then((m) => ({ default: m.AdminHead })));
const AdminBody = lazy(() => import("./ui/AdminView"));
const MeetHead = lazy(() => import("./ui/MeetView").then((m) => ({ default: m.MeetHead })));
const MeetBody = lazy(() => import("./ui/MeetView"));

/** If a screen fails to load (e.g. a new version was deployed and an old file is gone), offer a reload instead of a blank app. */
class Boundary extends Component<{ children: ReactNode; at?: string; head?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** at: which screen this is. Another one gets its own try. */
  componentDidUpdate(was: { at?: string }) {
    if (this.state.failed && was.at !== this.props.at) this.setState({ failed: false });
  }
  componentDidCatch(e: unknown) {
    console.error(e);
    // A missing chunk after an update: reload once, automatically.
    try {
      if (canReload() && !sessionStorage.getItem("tm.reloaded")) {
        sessionStorage.setItem("tm.reloaded", "1");
        location.reload();
      }
    } catch {}
  }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.head) return <BackBtn label={t("Back")} />;
    return (
      <div className="empty">
        <Tripo />
        {t("Something went wrong.")}{" "}
        {canReload() && (
          <button className="btn" onClick={() => location.reload()}>
            {t("Reload")}
          </button>
        )}
      </div>
    );
  }
}
/** On a first visit the phone doesn't keep the app yet: without a connection, loading the page again would lose all of it. */
const canReload = () => navigator.onLine || !!navigator.serviceWorker?.controller;

/** Whether edits wait to be sent, else whether the live connection is there, and who else is. */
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
        {navigator.onLine ? t("Saving…") : t("Offline: will sync")}
      </div>
    );
  if (!loaded) return null;
  const connected = others.length ? t("{names} online", { names: others.join(", ") }) : t("Live");
  return (
    <div className={`livedot${live ? " on" : ""}`} role="status" title={live ? t("Live") : t("Reconnecting")}>
      <i />
      {live ? connected : t("Offline")}
    </div>
  );
}

/* Edits the server refused: kept, with what was typed, until the person sends them again or discards them. */
const TYPED: Record<string, string> = {
  name: tk("Name"),
  about: tk("About"),
  hours: tk("Hours"),
  tips: tk("Tips"),
  notes: tk("Notes"),
  address: tk("Address"),
  bookHow: tk("How to book"),
  text: tk("Trip info"),
};
const isTyped = (entry: [string, unknown]): entry is [string, string] =>
  Object.hasOwn(TYPED, entry[0]) && typeof entry[1] === "string" && !!entry[1];
/** The texts inside a refused edit (translations too), so they can be read and copied. */
function typedIn(body: Record<string, unknown> | undefined): [string, string][] {
  const tr = Object.values((body?.tr || {}) as Record<string, Record<string, unknown> | null>);
  return [body, ...tr].flatMap((texts) => Object.entries(texts || {})).filter(isTyped);
}
/** Why the server refused it, in plain words. */
function whyNot(r: Rejected) {
  if (r.error === "other_person") {
    const who = useApp.getState().roster.find((p) => p.id === r.who)?.name;
    return who
      ? t("Made while {who} was signed in on this phone.", { who })
      : t("Made while someone else was signed in on this phone.");
  }
  if (r.error === "conflict") return t("Someone else changed the same text after you started.");
  if (r.error === "never_saved") return t("This place was never saved, so there is nothing to change.");
  if (r.error === "quota")
    return t("This trip has no space left. An owner can make room: Settings → Numbers and storage.");
  if (r.status === 404) return t("That place was deleted on another phone.");
  if (r.error === "owner_only") return t("Only the trip’s owner can do this.");
  if (r.error === "archived") return t("This trip is archived, so nothing can be changed.");
  if (r.status === 403) return t("You can only view this map.");
  return r.message || t("The map refused this change.");
}
const Typed = ({ label, text }: { label: string; text: string }) => (
  <p style={{ margin: "4px 0", whiteSpace: "pre-wrap", userSelect: "text" }}>
    <span className="status">{label}: </span>
    {text}
  </p>
);
const SHADE: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1500,
  background: "rgba(0,0,0,.45)",
  display: "grid",
  placeItems: "center",
  padding: 16,
};
const PANEL: CSSProperties = {
  background: "var(--panel)",
  color: "var(--ink)",
  borderRadius: 16,
  padding: 16,
  width: "min(420px, 100%)",
  maxHeight: "80vh",
  overflowY: "auto",
  boxSizing: "border-box",
  overflowWrap: "anywhere",
};
/** One of them: what it was about, why it was refused, what was typed, and what is there now after a conflict. */
function RefusedEdit({ edit }: { edit: Rejected }) {
  const t = useT();
  const place = useApp((s) => s.places.get(edit.id));
  const { key, col, kind, status, error, body, theirs } = edit;
  return (
    <section style={{ borderTop: "1px solid var(--line)", marginTop: 12, paddingTop: 12 }}>
      <b>{col === "trip" ? t("Trip info") : place?.name || edit.name || t("a place")}</b>
      {kind === "delete" && <> · {t("Delete")}</>}
      {kind === "restore" && <> · {t("Undo")}</>}
      <p className="status">{whyNot(edit)}</p>
      {typedIn(body).map(([field, text], i) => (
        <Typed key={i} label={theirs ? `${t(TYPED[field])} (${t("yours")})` : t(TYPED[field])} text={text} />
      ))}
      {typedIn(theirs).map(([field, text], i) => (
        <Typed key={`t${i}`} label={`${t(TYPED[field])} (${t("on the map now")})`} text={text} />
      ))}
      <div className="row">
        {status !== 404 && (
          <button className="btn" onClick={() => db.retry(key)}>
            {error === "conflict" ? t("Use mine instead") : t("Try again")}
          </button>
        )}
        <button className="btn danger" onClick={() => db.discard(key)}>
          {t("Discard")}
        </button>
      </div>
    </section>
  );
}
/** The button "… not saved", and the list it opens. */
function NotSaved() {
  const t = useT();
  const list = useApp((s) => s.rejected);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!list.length) setOpen(false);
  }, [list.length]);
  useBackStep(open && !!list.length, () => setOpen(false));
  if (!list.length) return null;
  if (!open)
    return (
      <button id="notSaved" className="notsaved" onClick={() => setOpen(true)}>
        {tn(list.length, "{n} change not saved", "{n} changes not saved")}
      </button>
    );
  return (
    <div style={SHADE} onClick={() => setOpen(false)}>
      <div
        id="notSavedList"
        style={PANEL}
        role="dialog"
        aria-modal="true"
        aria-label={t("Not saved")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{t("Not saved")}</h2>
          <button className="btn" autoFocus onClick={() => setOpen(false)}>
            {t("Close")}
          </button>
        </div>
        {list.map((r) => (
          <RefusedEdit key={r.key} edit={r} />
        ))}
      </div>
    </div>
  );
}

/* The phone's back button/gesture closes what is open instead of leaving the app: a screen, or over the list its menu, the
   search and the filters. A step inside a screen goes first (lib/nav.ts). One history entry is kept while anything is open.
   The browser goes back a moment after it is asked: what was opened in that moment stays open, and takes over the entry.
   Every entry of ours says so (pt: 1 while something is open, else 0). One without a mark was made by a link to a place
   (#place/…) that was opened in this page: the browser reports it like a step back, but it is none. (Or, without a #, by an
   older version of the app: going back to that one is a step.) */
let dropping = false; // the step back that is on its way is our own
const fromLink = () => {
  if (history.state) return false;
  history.replaceState({ pt: inside(useApp.getState()) ? 1 : 0 }, "");
  return !!location.hash;
};
function useBackButton() {
  const open = useApp(inside);
  useEffect(() => {
    fromLink();
    addEventListener("hashchange", fromLink);
    return () => removeEventListener("hashchange", fromLink);
  }, []);
  useEffect(() => {
    if (open && !history.state?.pt) history.pushState({ pt: 1 }, "");
    if (!open && history.state?.pt && !dropping) {
      dropping = true;
      history.back();
    } // closed in the app: drop our entry
  }, [open]);
  useEffect(() => {
    const onPop = () => {
      if (fromLink()) return;
      const ours = dropping;
      dropping = false;
      if (!inside(useApp.getState())) return;
      if (!ours) stepBack();
      if (inside(useApp.getState())) history.pushState({ pt: 1 }, ""); // something is still open: keep one entry
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
}

/** From the home screen: /<slug>/#settings opens the settings, once it is known that this is the owner. */
function useSettingsLink() {
  const owner = useApp((s) => s.role === "owner" && s.loaded);
  useEffect(() => {
    if (!owner) return;
    const look = () => {
      if (location.hash === "#settings") {
        history.replaceState(history.state, "", location.pathname + location.search);
        useApp.getState().openAdmin();
      }
    };
    look();
    addEventListener("hashchange", look);
    return () => removeEventListener("hashchange", look);
  }, [owner]);
}

/** Instead of the trip, after it was deleted. unsent: how many edits still wait on this phone. */
function TripGone({ unsent }: { unsent: number }) {
  const t = useT();
  return (
    <div className="signedout" role="alert">
      <Tripo big />
      <h2>{t("This trip was deleted")}</h2>
      <p>{t("Its owner removed it, and this phone’s copy is gone too.")}</p>
      {unsent > 0 && (
        <p>
          {tn(
            unsent,
            "{n} change was not sent yet. It waits on this phone in case the trip is brought back.",
            "{n} changes were not sent yet. They wait on this phone in case the trip is brought back.",
          )}
        </p>
      )}
      <p>
        <a href="/#trips">{t("Your trips")}</a>
      </p>
    </div>
  );
}

type OpenScreen = Pick<
  ReturnType<typeof useApp.getState>,
  "view" | "sel" | "formId" | "actDoc" | "meetSel" | "adminTab"
>;
/** The screen in the drawer: its head, its body, and a key by which the drawer remembers how far it was scrolled. */
function screenOf({ view, sel, formId, actDoc, meetSel, adminTab }: OpenScreen) {
  const list = { head: <ListHead />, body: <ListBody />, key: "list" };
  switch (view) {
    case "detail":
      return sel ? { head: <DetailHead />, body: <DetailBody />, key: `d:${sel}` } : list;
    case "form":
      return { head: <FormHead />, body: <FormBody key={formId || "new"} />, key: `f:${formId || "new"}` };
    case "trip":
      return { head: <TripHead />, body: <TripBody />, key: "trip" };
    case "activity":
      return { head: <ActivityHead />, body: <ActivityBody key={actDoc || "all"} />, key: `a:${actDoc || ""}` };
    case "people":
      return { head: <PeopleHead />, body: <PeopleBody />, key: "people" };
    case "meet":
      return { head: <MeetHead />, body: <MeetBody />, key: `meet:${meetSel || ""}` };
    case "admin":
      return { head: <AdminHead />, body: <AdminBody />, key: `admin:${adminTab}` };
    default:
      return list;
  }
}

/** The page of one trip: the map, the list over it, and the screen that is open. */
export default function App() {
  const t = useT();
  const view = useApp((s) => s.view);
  const sel = useApp((s) => s.sel);
  const picking = useApp((s) => !!s.picking);
  const toast = useApp((s) => s.toastMsg);
  const formId = useApp((s) => s.formId);
  const actDoc = useApp((s) => s.actDoc);
  const signedOut = useApp((s) => s.signedOut);
  const deleted = useApp((s) => s.deleted);
  const adminTab = useApp((s) => s.adminTab);
  const meetSel = useApp((s) => s.meetSel);
  const unsent = useApp((s) => s.pending);
  const passkey = useApp((s) => s.passkey);
  const visible = useComputeVisible();
  useBackButton();
  usePlaceLink();
  useSettingsLink();

  const { head, body, key } = screenOf({ view, sel, formId, actDoc, meetSel, adminTab });
  return (
    <VisibleContext.Provider value={visible}>
      <div id="app">
        <Boundary>
          <MapView />
        </Boundary>
        <TopBar />
        <Fab />
        <Sheet
          head={
            <Boundary at={view} head>
              <Suspense
                fallback={
                  <span data-loading="" style={{ display: "contents" }}>
                    <BackBtn label={t("Back")} />
                  </span>
                }
              >
                {head}
              </Suspense>
            </Boundary>
          }
          scrollKey={key}
          badge={<SyncBadge />}
        >
          <Boundary at={view}>
            <Suspense fallback={<div className="status">{t("Loading…")}</div>}>{body}</Suspense>
          </Boundary>
        </Sheet>
        {picking && (
          <div className="pick-hint" id="pickHint">
            {t("Tap the map to place the pin")}
          </div>
        )}
        {toast && (
          <div className="toast" id="toast" role="status">
            {toast}
          </div>
        )}
        <UndoBar />
        <NotSaved />
        <Leaving />
        {signedOut && <GetIn reason="signed-out" unsent={unsent} />}
        {passkey && !signedOut && !deleted && (
          <PasskeyPrompt key={passkey} need={passkey} tripId={HERE.id} onDone={refresh} />
        )}
        {deleted && <TripGone unsent={unsent} />}
      </div>
    </VisibleContext.Provider>
  );
}
