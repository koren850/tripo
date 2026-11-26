// The app's frame: the map, the bottom sheet with the current screen (list, place, form, trip info, people, activity),
// the phone's back button, and a sync badge. Screens used less often load on demand.
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { useApp, type View } from "./data/store";
import { VisibleContext, useComputeVisible } from "./lib/visible";
import MapView from "./map/MapView";
import Sheet from "./ui/Sheet";
import { DetailBody, DetailHead, Fab, ListBody, ListHead, TopBar } from "./ui/views";
import { TripBody, TripHead } from "./ui/TripView";
import { t, useT } from "./i18n";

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
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) {
    console.error(e);
    // A missing chunk after an update: reload once, automatically.
    try { if (!sessionStorage.getItem("pt.reloaded")) { sessionStorage.setItem("pt.reloaded", "1"); location.reload(); } } catch {}
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="status">{t("Something went wrong.")} <button className="btn" onClick={() => location.reload()}>{t("Reload")}</button></div>;
  }
}

function SyncBadge() {
  const t = useT();
  const pending = useApp((s) => s.pending), live = useApp((s) => s.live), online = useApp((s) => s.online), me = useApp((s) => s.me), loaded = useApp((s) => s.loaded);
  const others = online.filter((w) => w !== me);
  if (pending) return <div className="syncdot warn" role="status">{navigator.onLine ? t("Saving…") : t("Offline: will sync")}</div>;
  if (!loaded) return null;
  return (
    <div className={`livedot${live ? " on" : ""}`} role="status" title={live ? t("Live") : t("Reconnecting")}>
      <i />{live ? (others.length ? t("{names} online", { names: others.join(", ") }) : t("Live")) : t("Offline")}
    </div>
  );
}

/* The phone's back button/gesture closes the current screen instead of leaving the app. One history entry is kept
   while any screen other than the list is open; the in-app Back button uses the same entry. */
function useBackButton(view: View) {
  const prev = useRef<View>("list");
  useEffect(() => {
    if (view !== "list" && prev.current === "list" && !history.state?.pt) history.pushState({ pt: 1 }, "");
    if (view === "list" && history.state?.pt) history.back(); // closed some other way: drop our entry (popstate ignores it)
    prev.current = view;
  }, [view]);
  useEffect(() => {
    const onPop = () => {
      const s = useApp.getState();
      if (s.view === "list") return;
      s.back();
      if (useApp.getState().view !== "list") history.pushState({ pt: 1 }, ""); // still inside a screen: keep one entry
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
}

export default function App() {
  const t = useT();
  const view = useApp((s) => s.view), sel = useApp((s) => s.sel), picking = useApp((s) => !!s.picking), toast = useApp((s) => s.toastMsg);
  const formId = useApp((s) => s.formId), actDoc = useApp((s) => s.actDoc), signedOut = useApp((s) => s.signedOut);
  const adminTab = useApp((s) => s.adminTab), owner = useApp((s) => s.owner);
  const visible = useComputeVisible();
  useBackButton(view);

  let head, body, key: string;
  if (view === "detail" && sel) { head = <DetailHead />; body = <DetailBody />; key = "d:" + sel; }
  else if (view === "form") { head = <FormHead />; body = <FormBody key={formId || "new"} />; key = "f:" + (formId || "new"); }
  else if (view === "trip") { head = <TripHead />; body = <TripBody />; key = "trip"; }
  else if (view === "activity") { head = <ActivityHead />; body = <ActivityBody key={actDoc || "all"} />; key = "a:" + (actDoc || ""); }
  else if (view === "people") { head = <PeopleHead />; body = <PeopleBody />; key = "people"; }
  else if (view === "meet") { head = <MeetHead />; body = <MeetBody />; key = "meet:" + (useApp.getState().meetSel || ""); }
  else if (view === "admin") { head = <AdminHead />; body = <AdminBody />; key = "admin:" + adminTab; }
  else { head = <ListHead />; body = <ListBody />; key = "list"; }

  return (
    <VisibleContext.Provider value={visible}>
      <div id="app">
        <Boundary><MapView /></Boundary>
        <TopBar />
        <Fab />
        <Sheet head={<Boundary><Suspense fallback={null}>{head}</Suspense></Boundary>} scrollKey={key} badge={<SyncBadge />}>
          <Boundary><Suspense fallback={<div className="status">Loading…</div>}>{body}</Suspense></Boundary>
        </Sheet>
        {picking && <div className="pick-hint" id="pickHint">{t("Tap the map to place the pin")}</div>}
        {toast && <div className="toast" id="toast" role="status">{toast}</div>}
        {signedOut && <div className="signedout" role="alert"><h2>{t("You’re signed out")}</h2><p>{t("Open your personal link again to sign in.")}</p>{owner && <p>{t("If it no longer works, ask {owner} for a new one.", { owner })}</p>}</div>}
      </div>
    </VisibleContext.Provider>
  );
}
