// The page at "/": the trips of this phone, and for the host all trips of the site. Someone who is in one trip only goes
// straight there; someone who is in none sees how to get in, the same for everybody. The screens behind it are named in
// the address after "#", so that the phone's back button works: new, import, copy/<id>, join, host, about, trips.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { known } from "../../data/here";
import { useApp } from "../../data/store";
import { tk, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { Logo } from "../Tripo";
import { HostSecurity, HostSignIn, useHost, type Host } from "../people";
import { GetIn } from "../people/GetIn";
import { why } from "../people/api";
import { focusLost } from "../people/focus";
import { ago } from "../people/ui";
import { About } from "./About";
import { TRASH_DAYS, site } from "./api";
import { TripCard, TripLine, factsOf, nameOf } from "./cards";
import { Intro } from "./Intro";
import { BringIn } from "./BringIn";
import { CopyTrip } from "./CopyTrip";
import { Language } from "./Language";
import { NewTrip } from "./NewTrip";
import { Scene, colorOf } from "./Scene";
import { Step } from "./Step";
import { useTabTitle } from "./tabTitle";
import { TripActions, type Act } from "./TripActions";
import { useTrips, type HomeItem } from "./useTrips";
import { dayAfter, daysBetween, today } from "./when";

const hashNow = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
};
/** The address after "#": which screen is open. */
function useHash() {
  const [hash, setHash] = useState(hashNow);
  useEffect(() => {
    const onChange = () => setHash(hashNow());
    addEventListener("hashchange", onChange);
    addEventListener("popstate", onChange);
    return () => {
      removeEventListener("hashchange", onChange);
      removeEventListener("popstate", onChange);
    };
  }, []);
  return hash;
}
const go = (to: string) => {
  location.hash = to;
};

/** The page scrolls inside .homepage, and the keys only scroll what has the focus: so it gets it, when it is loaded and
 *  after each change of the screen, unless something on the screen has taken it. */
function useKeysScroll(screen: string) {
  useEffect(() => {
    const page = document.querySelector<HTMLElement>(".homepage");
    if (!page || !focusLost()) return;
    page.tabIndex = -1;
    page.focus({ preventScroll: true });
  }, [screen]);
}

/** The page without a trip: your trips, and the screens to make one or get into one. */
export default function Home() {
  const t = useT();
  const host = useHost();
  const isHost = !host.loading && !host.failed && host.need === null;
  const trips = useTrips(host, isHost);
  const { answer, here, lists } = trips;
  const hash = useHash();
  useKeysScroll(hash);
  const [menu, setMenu] = useState<string | null>(null); // the trip whose actions are open
  const first = useRef(hash === ""); // just arrived, and not by a link to a screen of this page
  const act: Act = async (work, done) => {
    try {
      await work();
      useApp.getState().toast(done);
      return true;
    } catch (e) {
      if ((e as { code?: string }).code !== "dismissed") useApp.getState().toast(why(e));
      return false;
    } finally {
      trips.refresh();
    }
  };

  // One trip, and nothing to manage: that trip. Offline without waiting for an answer.
  const only = answer?.trips.length === 1 ? answer.trips[0] : null;
  const settled = !!answer && (!answer.online || !host.loading);
  const leave = first.current && settled && !!only?.slug && (host.need === "signin" || !answer.online);
  useEffect(() => {
    if (leave) location.replace(`/${only!.slug}/`);
  }, [leave]); // eslint-disable-line react-hooks/exhaustive-deps

  const page = (body: ReactNode, look?: "wide" | "welcome") => (
    <Page
      look={look}
      onLogo={() => {
        first.current = false;
      }}
    >
      {body}
    </Page>
  );
  const [screen, detail = ""] = hash.split("/");
  // (a stranger gets no page for the host: they sign in with their passkey like every owner, or on /setup)
  const isForHost = screen === "host" && !host.loading && !host.failed && host.need === "signin";
  if (SCREENS.includes(screen) && !isForHost)
    return page(<NamedScreen screen={screen} detail={detail} host={host} isHost={isHost} trips={trips} />);

  /** For someone in no trip. Always the same marks, whatever is known yet: made anew, the toy would start over. */
  const welcome = (ready: boolean) =>
    page(
      <>
        {ready && needsKey(host) && <HostSignIn host={host} />}
        <Intro>{ready && <GetIn reason="home" below />}</Intro>
        {ready && <Foot isHost={isHost} />}
      </>,
      "welcome",
    );
  if (!settled && !here.length && !leave) return welcome(false); // most likely a first visit
  if (leave)
    return page(
      <div className="tgrid" aria-busy="true" aria-label={t("Loading…")}>
        <div className="tcard ghost" />
      </div>,
    );
  const nobody = !lists.mine.length && !lists.archived.length && !isHost;
  if (nobody && answer && !answer.online) return page(<NoConnection onAgain={trips.startOver} />);
  if (nobody) return welcome(true);
  const chosen = menu ? lists.byId.get(menu) : undefined;
  return page(
    <>
      <YourTrips host={host} isHost={isHost} trips={trips} act={act} onMore={setMenu} />
      <Foot isHost={isHost} />
      {chosen && (
        <TripActions key={chosen.id} trip={chosen} isHost={isHost} onClose={() => setMenu(null)} go={go} act={act} />
      )}
    </>,
    "wide",
  );
}

/** Signed in as the host, but the passkey is still to be made or checked. */
const needsKey = (host: Host) => host.need === "confirm" || host.need === "create";

/** The frame of every screen here: the logo, which leads to the trips, and the short messages. look: "wide" for lists,
 *  "welcome" for someone in no trip; else narrow, for one step. */
function Page({ look, onLogo, children }: { look?: "wide" | "welcome"; onLogo: () => void; children: ReactNode }) {
  const toast = useApp((s) => s.toastMsg);
  return (
    <div className={`homepage${look ? " wide" : ""}`}>
      <header className="homebar">
        <a href="/#trips" onClick={onLogo} draggable={false}>
          <Logo />
        </a>
      </header>
      <main className={look}>{children}</main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** Each link carries the name it leads to as its id: accessibility checkers take a link to "#…" for one that jumps within the
 *  page, and look for what it jumps to. */
function Foot({ isHost }: { isHost: boolean }) {
  const t = useT();
  return (
    <footer className="homefoot">
      {isHost && (
        <a id="host" href="/#host">
          {t("Passkeys and log of this site")}
        </a>
      )}
      <a id="about" href="/#about">
        {t("About this site")}
      </a>
      <Language />
    </footer>
  );
}

/* ---------- the screens named in the address ---------- */

type Trips = ReturnType<typeof useTrips>;
/** Their names, and what the browser's tab says. */
const TITLES: Record<string, string> = {
  about: tk("About this site"),
  join: tk("Join with a code"),
  host: tk("Passkeys and log of this site"),
  new: tk("New trip"),
  import: tk("Bring in a trip"),
  copy: tk("Copy as a new trip"),
};
const SCREENS = Object.keys(TITLES);
const toTrips = () => go("trips");

/** One of SCREENS. detail: what comes after its name in the address (new/when, copy/<id>). */
function NamedScreen({
  screen,
  detail,
  host,
  isHost,
  trips,
}: {
  screen: string;
  detail: string;
  host: Host;
  isHost: boolean;
  trips: Trips;
}) {
  const t = useT();
  useTabTitle(t(TITLES[screen]));
  if (screen === "about")
    return (
      <Step title={t("About this site")} onBack={toTrips}>
        <About />
      </Step>
    );
  if (screen === "join")
    return (
      <>
        <div className="stepbar">
          <button type="button" className="back" onClick={toTrips}>
            <Icon n="back" size={18} /> {t("Back")}
          </button>
        </div>
        <GetIn reason="home" />
      </>
    );
  if (screen === "host")
    return (
      <Step title={isHost ? t("This site") : t("For the host")} onBack={toTrips}>
        {isHost ? <HostSecurity host={host} /> : <HostSignIn host={host} />}
      </Step>
    );

  // The others make a trip, which only the host can.
  if (host.loading || (screen === "copy" && !trips.answer)) return <p className="status">{t("Loading…")}</p>;
  if (!isHost)
    return (
      <Step title={t("Only the host makes trips")} lead={t("The host is whoever runs this site.")} onBack={toTrips}>
        <HostSignIn host={host} />
      </Step>
    );
  const onHome = () => {
    trips.refresh();
    toTrips();
  };
  if (screen === "new") return <NewTrip step={detail} go={go} onHome={onHome} />;
  if (screen === "import") return <BringIn onHome={onHome} />;
  const source = trips.lists.byId.get(detail);
  if (source && !source.elsewhere) return <CopyTrip key={source.id} trip={source} onHome={onHome} />;
  return (
    <Step title={t("This trip isn’t open on this phone")} onBack={toTrips}>
      <p>{t("Only an owner can copy a trip, on a device that is signed in to it.")}</p>
    </Step>
  );
}

/** Nothing is saved here, and the site doesn't answer. */
function NoConnection({ onAgain }: { onAgain: () => void }) {
  const t = useT();
  const knowsTrips = Object.keys(known()).length > 0;
  return (
    <Step
      title={t("Can’t reach the site right now")}
      lead={knowsTrips ? undefined : t("No trip is saved on this phone yet, so this needs a connection.")}
      onBack={() => history.back()}
    >
      <button type="button" className="btn primary big" onClick={onAgain}>
        {t("Try again")}
      </button>
    </Step>
  );
}

/* ---------- the trips ---------- */

/** Something didn't load, with a way to try again. role: "alert" for what went wrong, "status" for what is only good to
 *  know. */
function LoadProblem({
  cls,
  role,
  onAgain,
  children,
}: {
  cls: string;
  role: "alert" | "status";
  onAgain: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <p className={cls} role={role}>
      {children}{" "}
      <button type="button" className="linkish" onClick={onAgain}>
        {t("Try again")}
      </button>
    </p>
  );
}

/** The trips of this phone, then for the host the others of the site, the archived and the deleted ones. */
function YourTrips({
  host,
  isHost,
  trips: { answer, lists, siteFailed, load, loadSite },
  act,
  onMore,
}: {
  host: Host;
  isHost: boolean;
  trips: Trips;
  act: Act;
  onMore: (id: string) => void;
}) {
  const t = useT();
  const { mine, others, archived, deleted } = lists;
  const more = (trip: HomeItem) => (isHost || trip.role === "owner" ? () => onMore(trip.id) : undefined);
  return (
    <>
      <div className="homehead">
        <h1>{t("Your trips")}</h1>
        {isHost && mine.length + others.length > 0 && (
          <a className="btn primary" id="newTrip" href="/#new">
            <Icon n="plus" size={20} sw={2.4} />
            {t("New trip")}
          </a>
        )}
      </div>
      {answer && !answer.online && (
        <LoadProblem cls="offnote" role="status" onAgain={load}>
          {t("No connection. These trips are saved on this phone.")}
        </LoadProblem>
      )}
      {host.failed && answer?.online && (
        <LoadProblem cls="offnote" role="alert" onAgain={host.reload}>
          {host.failed}
        </LoadProblem>
      )}
      {needsKey(host) && (
        <div className="hostcard">
          <HostSignIn host={host} />
        </div>
      )}
      {mine.length > 0 && (
        <ul className="tgrid">
          {mine.map((trip, i) => (
            <TripCard key={trip.id} trip={trip} first={i === 0 && mine.length !== 2} onMore={more(trip)} />
          ))}
        </ul>
      )}
      {!mine.length && isHost && <FirstTrip othersThere={others.length > 0} />}
      <div className="homeacts">
        {isHost && (
          <a className="btn" href="/#import">
            <Icon n="bag" size={20} />
            {t("Bring in a trip")}
          </a>
        )}
        <a className="btn" href="/#join">
          {t("Join with a code")}
        </a>
      </div>
      {siteFailed && (
        <LoadProblem cls="pwrong" role="alert" onAgain={loadSite}>
          {t("The site’s other trips can’t be shown.")} {siteFailed}
        </LoadProblem>
      )}
      {others.length > 0 && (
        <section>
          <h2>{t("Other trips on this site")}</h2>
          <p className="small">{t("You manage them as the host. To open one, ask its owner for an invitation.")}</p>
          <ul className="tlines">
            {others.map((trip) => (
              <TripLine
                key={trip.id}
                trip={trip}
                note={<bdi dir="ltr">{`/${trip.slug}/`}</bdi>}
                onMore={() => onMore(trip.id)}
              />
            ))}
          </ul>
        </section>
      )}
      {archived.length > 0 && (
        <details className="tfold">
          <summary>
            <h2>{t("Archived")}</h2> <span className="small">{archived.length}</span>
          </summary>
          <ul className="tlines">
            {archived.map((trip) => (
              <TripLine key={trip.id} trip={trip} note={factsOf(trip) || undefined} onMore={more(trip)} />
            ))}
          </ul>
        </details>
      )}
      {deleted.length > 0 && (
        <details className="tfold" id="trash">
          <summary>
            <h2>{t("Deleted")}</h2> <span className="small">{deleted.length}</span>
          </summary>
          <ul className="tlines">
            {deleted.map((trip) => (
              <DeletedTrip key={trip.id} trip={trip} act={act} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** For the host, in place of the cards: this phone is in no trip, or there is none at all. */
function FirstTrip({ othersThere }: { othersThere: boolean }) {
  const t = useT();
  return (
    <div className="firsttrip">
      <Scene color={colorOf({ id: "first" })} />
      <h2>{othersThere ? t("You’re not in a trip on this phone") : t("Where are you going?")}</h2>
      <p>{t("Make a map for your trip, fill it together, and take it along offline.")}</p>
      <a className="btn primary big" href="/#new">
        {othersThere ? t("New trip") : t("Make the first trip")}
      </a>
    </div>
  );
}

/** A deleted trip: until when it can be brought back, and the button for it. */
function DeletedTrip({ trip, act }: { trip: HomeItem; act: Act }) {
  const t = useT();
  const name = nameOf(trip);
  const erasedOn = dayAfter(today(new Date(trip.deleted_at || Date.now())), TRASH_DAYS);
  const daysLeft = daysBetween(today(), erasedOn);
  const note =
    daysLeft > 0
      ? tn(daysLeft, "Deleted {when} · erased in {n} day", "Deleted {when} · erased in {n} days", {
          when: ago(trip.deleted_at),
        })
      : t("Being erased");
  return (
    <TripLine trip={trip} note={note}>
      <button
        type="button"
        className="btn small-btn"
        aria-label={t("Bring back {name}", { name })}
        onClick={() => act(() => site.setStatus(trip.id, "active"), t("“{title}” is back", { title: name }))}
      >
        {t("Bring back")}
      </button>
    </TripLine>
  );
}
