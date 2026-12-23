// The app's start: fonts, styles, which trip this address is, then the first render once the saved language is set, then
// sync, photos and the service worker. Without a trip: the trips of this phone, or how to get in.
// Fonts: each subset only downloads when the page uses its characters (latin-ext, cyrillic, greek). Other scripts
// (Hebrew, Arabic, CJK, Thai…) use the phone's own fonts.
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-ext-400.css";
import "@fontsource/inter/latin-ext-500.css";
import "@fontsource/inter/latin-ext-600.css";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/cyrillic-500.css";
import "@fontsource/inter/cyrillic-600.css";
import "@fontsource/inter/greek-400.css";
import "@fontsource/inter/greek-500.css";
import "@fontsource/inter/greek-600.css";
import "@fontsource/bricolage-grotesque/latin-700.css";
import "@fontsource/bricolage-grotesque/latin-ext-700.css";
import "./styles.css";
import App, { WAY_IN } from "./App";
import { api, findTrip, HERE, known, local, myTrips, remember, wipe } from "./data/here";
import { keepPhotos } from "./data/media";
import { loadPrefs } from "./data/store";
import { start } from "./data/sync";
import * as places from "./lib/places";
import { registerSW } from "./sw-register";
import { bootLang, setLang, t, tk } from "./i18n";

const root = createRoot(document.getElementById("root")!);

/** Instead of a trip: a few words, and what to do. */
function Door({ title, text, trips = [], again }: { title: string; text?: string; trips?: { slug: string; name: string }[]; again?: boolean }) {
  return (
    <main className="signedout"><h1>{title}</h1>
      {text && <p>{text}</p>}
      {trips.map((x) => <p key={x.slug}><a href={`/${x.slug}/`}>{x.name}</a></p>)}
      {again && <button className="btn" onClick={() => location.reload()}>{t("Try again")}</button>}
    </main>
  );
}
const NO_TRIP = { title: tk("Sign in to open this trip"), text: WAY_IN };
async function home() {
  const mine = await myTrips();
  for (const x of mine || []) if (x.status === "deleted") await wipe(x.id); else if (x.slug) remember(x.id, x.slug, x.name);
  // Signed in now, or without a connection the ones this phone has kept.
  const trips = mine ? mine.flatMap((x) => (x.slug && x.status !== "deleted" ? [{ slug: x.slug, name: x.name || x.slug }] : []))
    : Object.values(known()).flatMap((x) => (x.slug ? [{ slug: x.slug, name: x.name || x.slug }] : []));
  if (trips.length === 1) location.replace(`/${trips[0].slug}/`);
  else if (trips.length) root.render(<Door title={t("Your trips")} trips={trips} />);
  else if (mine) root.render(<Door title={t("No trips on this phone yet")} text={t(WAY_IN)} />);
  else root.render(<Door title={t("Can’t reach the map right now")} again />);
}

async function open() {
  const found = await findTrip();
  if (found === "open") {
    (places as { setPhotoBase?: (path: string) => void }).setPhotoBase?.(api("blob/"));
    // The installed app is this trip's: its name and address. The answer needs the trip's cookie.
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (link) { link.crossOrigin = "use-credentials"; link.href = `/t/${HERE.id}/manifest.webmanifest`; }
    loadPrefs();
  }
  // Use the saved dictionary before the first render, so the app never flashes in the wrong language.
  await setLang((HERE.id && local.get("lang")) || bootLang()).catch(() => {});
  if (found === "open") { root.render(<App />); start(); keepPhotos(); }
  else if (found === "home") await home();
  else if (found === "not_found") root.render(<Door title={t(NO_TRIP.title)} text={t(NO_TRIP.text)} />);
  else if (found === "trip_deleted") root.render(<Door title={t("This trip was deleted")} />);
  else root.render(<Door title={t("Can’t reach the map right now")} text={t("This trip isn’t saved on this phone yet, so opening it needs a connection.")} again />);
}
open();
registerSW();
