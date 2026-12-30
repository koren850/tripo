// The app's frame: the map, the drawer with the screen that is open (list, place, form, trip info, people, activity), the
// messages, and the phone's back button. Its own small parts are in ui/frame/. Screens used less often load on demand.
import { Component, useEffect, type ReactNode } from "react";
import { inside, useApp } from "./data/store";
import { refresh } from "./data/sync";
import { HERE } from "./data/here";
import { VisibleContext, useComputeVisible } from "./lib/visible";
import { stepBack } from "./lib/nav";
import { own } from "./lib/own";
import { tripTitle } from "./lib/trip";
import MapView from "./map/MapView";
import Sheet from "./ui/Sheet";
import { Tripo } from "./ui/Tripo";
import { BackBtn } from "./ui/detail/BackBtn";
import { DetailBody, DetailHead } from "./ui/detail/DetailView";
import { AddOverList, Fab } from "./ui/list/Fab";
import { useArrows } from "./ui/list/arrows";
import { ListBody, ListHead } from "./ui/list/ListView";
import { TopBar } from "./ui/list/TopBar";
import { UndoBar } from "./ui/detail/Undo";
import { addressNow, cleanAddress, usePlaceLink, writeAddress } from "./lib/placelink";
import { Leaving } from "./ui/Leaving";
import { TripBody, TripHead } from "./ui/TripView";
import { Cover } from "./ui/frame/Cover";
import { Messages } from "./ui/frame/Messages";
import { SkipToList } from "./ui/frame/SkipToList";
import {
  activityFile,
  adminFile,
  formFile,
  meetFile,
  newsFile,
  peopleFile,
  useScreensAhead,
} from "./ui/frame/OnDemand";
import { Badge } from "./ui/frame/SyncBadge";
import { PasskeyPrompt } from "./ui/people/Passkeys";
import { field, t, useT } from "./i18n";

/** What shows until a screen's file is there: its way back, and after a while the words (.late in styles/base.css). */
const WaitingHead = () => (
  <span data-loading="" style={{ display: "contents" }}>
    <BackBtn label={t("Back")} />
  </span>
);
const WaitingBody = () => <div className="status late">{t("Loading…")}</div>;
const FormHead = formFile.part((m) => m.FormHead, <WaitingHead />);
const FormBody = formFile.part((m) => m.default, <WaitingBody />);
const ActivityHead = activityFile.part((m) => m.ActivityHead, <WaitingHead />);
const ActivityBody = activityFile.part((m) => m.default, <WaitingBody />);
const PeopleHead = peopleFile.part((m) => m.PeopleHead, <WaitingHead />);
const PeopleBody = peopleFile.part((m) => m.default, <WaitingBody />);
const AdminHead = adminFile.part((m) => m.AdminHead, <WaitingHead />);
const AdminBody = adminFile.part((m) => m.default, <WaitingBody />);
const MeetHead = meetFile.part((m) => m.MeetHead, <WaitingHead />);
const MeetBody = meetFile.part((m) => m.default, <WaitingBody />);

const NewsHead = newsFile.part((m) => m.NewsHead, <WaitingHead />);
const NewsBody = newsFile.part((m) => m.default, <WaitingBody />);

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

/* The phone's back button/gesture closes what is open instead of leaving the app: a screen, or over the list its menu, the
   search and the filters. A step inside a screen goes first (lib/nav.ts). One history entry is kept while anything is open.
   The browser goes back a moment after it is asked: what was opened in that moment stays open, and takes over the entry.
   Every entry of ours says so (pt: 1 while something is open, else 0). One without a mark was made by a link to a place
   (#place/…) that was opened in this page: the browser reports it like a step back, but it is none. (Or, without a #, by an
   older version of the app: going back to that one is a step.) The entry for a place names it in its address
   (lib/placelink.ts), and only that one: going back to one of ours takes the name out before "hashchange" is told, or the
   place would open again. Going forward to it does open it again. */
let dropping = false; // the step back that is on its way is our own
const fromLink = () => {
  if (history.state) return false;
  history.replaceState({ pt: inside(useApp.getState()) ? 1 : 0 }, "");
  return !!location.hash;
};
/** The browser's Back closes what is open in the app instead of leaving it. While something is open, the browser's history
 *  holds one entry of ours (`pt`); Back uses it up, and it is put back when something is still open. */
function useBackButton() {
  const open = useApp(inside);
  const place = useApp((s) => (s.view === "detail" ? s.sel : null));
  useEffect(() => {
    // The page's first entry is never ours: something can be open already (the question for a passkey), and Back closes it
    // only when there is an entry before it.
    if (!history.state) history.replaceState({ pt: 0 }, "");
    addEventListener("hashchange", fromLink);
    return () => removeEventListener("hashchange", fromLink);
  }, []);
  useEffect(() => {
    // (as it is now: what was drawn can be one step behind, and then our entry would be dropped while something is open)
    const open = inside(useApp.getState());
    if (open && !history.state?.pt) history.pushState({ pt: 1 }, "", addressNow());
    if (!open && history.state?.pt && !dropping) {
      dropping = true;
      history.back();
    } // closed in the app: drop our entry
  }, [open]);
  useEffect(writeAddress, [open, place]); // (after the entry was made)
  useEffect(() => {
    const onPop = () => {
      if (fromLink()) return;
      const ours = dropping;
      dropping = false;
      if (!inside(useApp.getState())) {
        if (ours) cleanAddress();
        return;
      }
      if (!ours) stepBack();
      cleanAddress();
      if (inside(useApp.getState())) history.pushState({ pt: 1 }, "", addressNow()); // something is still open: keep one entry
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
}

/** From the home screen and the admin's pages: /<slug>/#settings, #people, #people/<id of a person> and #history open these
 *  screens, once it is known that this is an owner. */
function useScreenLink() {
  const owner = useApp((s) => s.role === "owner" && s.loaded);
  useEffect(() => {
    if (!owner) return;
    const look = () => {
      const { openAdmin, openPeople, setView } = useApp.getState();
      const [screen, person] = location.hash.split("/");
      const screens: Record<string, () => void> = {
        "#settings": () => openAdmin(),
        "#people": () => openPeople(person),
        "#history": () => setView("activity"),
      };
      const open = own(screens, screen);
      if (!open) return;
      history.replaceState(history.state, "", location.pathname + location.search);
      open();
    };
    look();
    addEventListener("hashchange", look);
    return () => removeEventListener("hashchange", look);
  }, [owner]);
}

/** The browser's tab names the screen that is open, or the place, before the trip. */
function useTabName(isShown: boolean) {
  const t = useT();
  const screen = useApp((s) => {
    if (s.view === "detail") return s.sel ? field(s.places.get(s.sel), "name") : "";
    const names: Partial<Record<typeof s.view, string>> = {
      trip: t("Trip info"),
      activity: t("History"),
      people: t("People"),
      admin: t("Settings"),
      news: t("What’s new"),
      form: s.formId ? t("Edit place") : t("New place"),
      meet: t("Share where to meet"),
    };
    return names[s.view] ?? "";
  });
  const title = [screen, tripTitle()].filter(Boolean).join(" · ");
  useEffect(() => {
    if (isShown) document.title = title; // (else the page that took its place names it)
  });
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
    case "news":
      return { head: <NewsHead />, body: <NewsBody />, key: "news" };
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
  const formId = useApp((s) => s.formId);
  const actDoc = useApp((s) => s.actDoc);
  const over = useApp((s) => s.signedOut || s.deleted);
  const adminTab = useApp((s) => s.adminTab);
  const meetSel = useApp((s) => s.meetSel);
  const passkey = useApp((s) => s.passkey);
  useApp((s) => s.trip); // its title is on the page
  useTabName(!over);
  const visible = useComputeVisible();
  useBackButton();
  usePlaceLink();
  useScreenLink();
  useScreensAhead();
  useArrows(visible.rows);

  if (over)
    return (
      <div id="app">
        <Cover />
      </div>
    );
  const { head, body, key } = screenOf({ view, sel, formId, actDoc, meetSel, adminTab });
  return (
    <VisibleContext.Provider value={visible}>
      <div id="app">
        <SkipToList />
        <header>
          <h1 className="sr">{tripTitle()}</h1>
        </header>
        <Boundary>
          <MapView />
        </Boundary>
        <TopBar />
        <Fab />
        <Sheet
          head={
            <Boundary at={view} head>
              {head}
            </Boundary>
          }
          scrollKey={key}
          badge={<Badge />}
        >
          <Boundary at={view}>{body}</Boundary>
        </Sheet>
        <AddOverList />
        {picking && (
          <div className="pick-hint" id="pickHint">
            {t("Tap the map to place the pin")}
          </div>
        )}
        <Messages />
        <UndoBar />
        <Leaving />
        {passkey && <PasskeyPrompt key={passkey} need={passkey} tripId={HERE.id} onDone={refresh} />}
      </div>
    </VisibleContext.Provider>
  );
}
