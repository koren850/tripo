// The app's start: styles (with the fonts), which trip this address is, then the first render once the saved language is set
// and the saved copy of the trip is read, then sync, and when the map stands the photos and the service worker. At "/": the
// home screen (ui/home/), which loads only there; for someone with one trip under way, or only one to come, that trip.
import "./lib/old-browsers"; // first: the rest counts on it
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";
import { dropOldEdits } from "./data/deleted-trips";
import { api, findTrip, HERE, known, local } from "./data/here";
import { later, laterIsNow } from "./data/later";
import { keepPhotos } from "./data/media";
import { loadPrefs } from "./data/store";
import { start } from "./data/sync";
import { watchPastes } from "./lib/paste";
import { setPhotoBase } from "./lib/places";
import { setNameHere, tripTitle } from "./lib/trip";
import { setMapTrip } from "./map/offline";
import { useSavedMap } from "./map/savedMapState";
import { registerSW } from "./sw-register";
import { Tripo } from "./ui/Tripo";
import { onlyTrip } from "./ui/home/remembered";
import { GetIn } from "./ui/people/GetIn";
import { bootLang, setLang, t } from "./i18n";

const root = createRoot(document.getElementById("root")!);

/** Instead of a trip: a few words, and what to do. again: the words on a button that loads the page again. */
function Door({ title, text, again }: { title: string; text?: string; again?: string }) {
  return (
    <main className="signedout">
      <Tripo big />
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      {again && (
        <p>
          <button className="btn" onClick={() => location.reload()}>
            {again}
          </button>
        </p>
      )}
      {/* (On the home page itself this link leads nowhere else.) */}
      {location.pathname !== "/" && (
        <p>
          <a href="/#trips">{t("Your trips")}</a>
        </p>
      )}
    </main>
  );
}
/** An error that no screen has caught (App.tsx has a boundary for each): React then takes everything away, and the page would
 *  stay white. It is loaded again only when the person asks, so an error at every start can't go round for ever. */
class LastBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error(e);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Door
        title={t("Something went wrong.")}
        text={t("Load the page again. Changes that weren’t sent yet are safe on this device.")}
        again={t("Reload")}
      />
    );
  }
}
/** What is installed from here: the trip, with its name and address (the answer needs its cookie), or from the home page the
 *  whole app. */
function linkManifest(href: string) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link) return;
  link.crossOrigin = "use-credentials";
  link.href = href;
}
/** The drawn map's code, early: it is what the person waits for longest. It is only fetched here, behind everything that is
 *  more urgent; drawnMap.ts runs it. (The links: scripts/build/map-link.ts.) */
function fetchMapCode() {
  for (const { href } of document.querySelectorAll<HTMLLinkElement>('link[rel="tm-map"]')) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.setAttribute("fetchpriority", "low");
    link.href = href;
    document.head.append(link);
  }
}
/** So long the map may take to stand before the rest is fetched all the same (it may never come). */
const MAP_MS = 15_000;
/** What can wait (data/later.ts) waits for the map, or until the person puts the app away. */
function laterAfterMap() {
  useSavedMap.subscribe((s) => s.drawn && laterIsNow());
  setTimeout(laterIsNow, MAP_MS);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && laterIsNow());
}
/** So long the first picture waits for the copy on this phone. It is nearly always there sooner, and then the trip shows
 *  once and not twice, first empty and then full. Longer where there is one (this trip was open here before), for the sake
 *  of slow phones. */
const COPY_MS = { opened: 600, first: 150 };
/** The trip: its copy is read, then the first render. */
async function showTrip() {
  setNameHere(known()[HERE.id]?.name);
  document.title = tripTitle();
  await new Promise<void>((show) => {
    start(show);
    setTimeout(show, local.get("session") ? COPY_MS.opened : COPY_MS.first);
  });
  root.render(
    <LastBoundary>
      <App />
    </LastBoundary>,
  );
  watchPastes();
  fetchMapCode();
  laterAfterMap();
  later(keepPhotos);
  // A phone that has the app already looks for a new version as always.
  if (navigator.serviceWorker?.controller) registerSW();
  else later(registerSW);
}
/** Find the trip of this address and show it, or say why not. */
async function open() {
  // Before anything is drawn, so that nobody sees the home page on the way to the trip that opens by itself.
  const only = onlyTrip();
  if (only) {
    history.replaceState(history.state, "", `/${only}/${location.search}`);
    document.documentElement.classList.add("trip-page"); // (static/start.js)
  }
  const home = location.pathname === "/" ? import("./ui/home/Home") : null; // (asked for at once, awaited below)
  home?.catch(() => {});
  // An address that is new here waits for the server, on a bad connection for up to 20 seconds: say so meanwhile.
  let waiting = true;
  setTimeout(async () => {
    if (waiting) await setLang(bootLang()).catch(() => {});
    if (waiting)
      root.render(
        <main className="signedout">
          <Tripo big />
          <p role="status">{t("Loading…")}</p>
        </main>,
      );
  }, 1000);
  const found = await findTrip();
  const Home = home && (await home).default; // (still "waiting": on a bad connection this takes long too)
  waiting = false;
  if (found === "open") {
    setPhotoBase(api("blob/"));
    setMapTrip(HERE.id);
    linkManifest(`/t/${HERE.id}/manifest.webmanifest`);
    loadPrefs();
  } else if (Home) linkManifest("/app.webmanifest");
  // Use the saved dictionary before the first render, so the app never flashes in the wrong language.
  await setLang((HERE.id && local.get("lang")) || bootLang()).catch(() => {});
  if (found === "open") {
    await showTrip();
    if (only) later(() => import("./ui/home/api").then((home) => home.checkOnlyTrip()).catch(() => {}));
  } else if (Home) {
    root.render(
      <LastBoundary>
        <Home />
      </LastBoundary>,
    );
  } else if (found === "not_found") root.render(<GetIn reason="trip" />);
  else if (found === "trip_deleted")
    root.render(
      <Door
        title={t("This trip was deleted")}
        text={t("The site’s admin removed it, and this device’s copy is gone too.")}
      />,
    );
  else
    root.render(
      <Door
        title={t("Can’t reach the map right now")}
        text={t("This trip isn’t saved on this device yet, so opening it needs a connection.")}
        again={t("Try again")}
      />,
    );
  dispatchEvent(new Event("tm:started"));
  if (found !== "open") registerSW();
}
// Pictures and the links around them can't be dragged out of the page. (Text can, and files can be dropped in.)
addEventListener("dragstart", (e) => {
  if (e.target instanceof Element && e.target.closest("img, svg, a")) e.preventDefault();
});
// (Else static/start.js has said that this browser is too old.)
if (!window.tmTooOld) {
  dropOldEdits().catch(() => {});
  open().catch((e) => {
    console.warn("start", e);
    registerSW();
    dispatchEvent(new Event("tm:failed")); // static/start.js loads the page again
  });
}
