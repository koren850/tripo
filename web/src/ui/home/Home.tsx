// The page at "/": the trips of this phone, and for the host all trips of the site. With one trip under way, or only
// one that isn't over, someone goes straight there (tripToOpen in when.ts); someone who is in none sees how to get in,
// the same for everybody. The screens behind it are named in the address after "#", so that the phone's back button
// works: new, import, copy/<id>, join, host (and its parts: Admin.tsx), about, trips, and for the host open/<id> and
// join/<id>, about a trip they aren't in (Visit.tsx).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { known, takeLeftTrip } from "../../data/here";
import { useApp } from "../../data/store";
import { stepBack } from "../../lib/nav";
import { t, tk, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { Logo } from "../Tripo";
import { HostSignIn, useHost, type Host } from "../people";
import { GetIn } from "../people/GetIn";
import { why } from "../people/api";
import { focusLost } from "../people/focus";
import { ago } from "../people/ui";
import { About } from "./About";
import { Admin } from "./Admin";
import { TRASH_DAYS, site } from "./api";
import { DatedLine, TripCard, TripLine, isAway, nameOf } from "./cards";
import { Intro } from "./Intro";
import { BringIn } from "./BringIn";
import { CopyTrip } from "./CopyTrip";
import { Language } from "./Language";
import { NewTrip } from "./NewTrip";
import { Scene } from "./Scene";
import { Step } from "./Step";
import { useTabTitle } from "./tabTitle";
import { TripActions, type Act } from "./TripActions";
import { useTrips, type HomeItem } from "./useTrips";
import { JoinTrip, OpenTrip, visit } from "./Visit";
import { dayAfter, daysBetween, inParts, today, tripToOpen } from "./when";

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

/** The phone's Back closes what is open over the page (a menu, a question, an invitation that is shown once) instead of
 *  leaving the screen: while something is open there is one more entry in the browser's history, marked `over`. */
function useBackCloses() {
  const open = useApp((s) => s.steps > 0);
  useEffect(() => {
    if (open) {
      if (!history.state?.over) history.pushState({ over: 1 }, "");
      return;
    }
    // Closed by a button: take the entry away. Not when that button leads somewhere: then a newer entry is on its way.
    const id = window.setTimeout(() => {
      if (history.state?.over) history.back();
    });
    return () => clearTimeout(id);
  }, [open]);
  useEffect(() => {
    const onPop = () => {
      const isOpen = useApp.getState().steps > 0;
      if (history.state?.over) {
        if (!isOpen) history.back(); // left behind by a button that led somewhere
      } else if (isOpen) {
        stepBack();
        if (useApp.getState().steps > 1) history.pushState({ over: 1 }, ""); // one more is open below it
      }
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
}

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
  const isHost = !host.loading && host.need === null;
  const hash = useHash();
  const first = useRef(hash === ""); // just arrived, and not by a link to a screen of this page: a trip may open by itself
  const trips = useTrips(host, isHost, !first.current);
  const { answer, settled, lists } = trips;
  useKeysScroll(hash);
  useBackCloses();
  useEffect(sayWhatWasLeft, []);
  const [menu, setMenu] = useState<string | null>(null); // the trip whose actions are open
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
      if (isHost) host.reload(); // (what was done is in the log now)
    }
  };

  const [opening, setOpening] = useState<string | null>(null); // the trip that the host opens as the admin
  const openAsHost = (trip: HomeItem, at = "") => {
    if (opening) return;
    setOpening(trip.id);
    visit(trip.id, !trip.elsewhere).then(
      (opened) => location.assign(`/${opened.slug}/${at}`),
      (e) => {
        setOpening(null);
        useApp.getState().toast(why(e));
      },
    );
  };
  // Back from the trip to this page as the browser kept it: nothing is being opened any more.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) setOpening(null);
    };
    addEventListener("pageshow", shown);
    return () => removeEventListener("pageshow", shown);
  }, []);

  // The one trip that matters now, and nothing to manage: that trip. Offline without waiting for an answer.
  const only = answer && tripToOpen(answer.trips.filter((trip) => !trip.visiting));
  const leave = first.current && settled && !!only?.slug && host.need === "signin";
  useEffect(() => {
    if (leave) location.replace(`/${only!.slug}/`);
  }, [leave]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the list is on the screen it stays, whatever a later answer says.
  const listShows = trips.sure && !leave && lists.mine.length > 0;
  useEffect(() => {
    if (listShows) first.current = false;
  }, [listShows]);

  const [screen, detail = "", more = ""] = hash.split("/");
  const page = (body: ReactNode, look?: "wide" | "welcome") => (
    <Page
      look={look}
      isHost={isHost && screen !== "host"}
      onLogo={() => {
        first.current = false;
      }}
    >
      {body}
    </Page>
  );
  // (a stranger gets no page for the host: they sign in with their passkey like every owner, or on /setup)
  // Someone who was the host a moment ago isn't a stranger: they are asked to sign in again, right there.
  const wasHost = useRef(false);
  if (isHost) wasHost.current = true;
  const isForHost = screen === "host" && !host.loading && !host.failed && host.need === "signin" && !wasHost.current;
  const chosen = menu ? lists.byId.get(menu) : undefined;
  const actions = chosen && (
    <TripActions key={chosen.id} trip={chosen} isHost={isHost} onClose={() => setMenu(null)} go={go} act={act} />
  );
  const ways = { opening, onOpen: openAsHost, onMore: setMenu };
  if (SCREENS.includes(screen) && !isForHost)
    return page(
      <>
        <NamedScreen
          screen={screen}
          detail={detail}
          more={more}
          host={host}
          isHost={isHost}
          wasHost={wasHost.current}
          trips={trips}
          act={act}
          {...ways}
        />
        {actions}
      </>,
      screen === "host" && isHost ? "wide" : undefined,
    );

  // Who this is isn't known yet, or they are on their way to their trip: a quiet page, never one that is for someone else.
  if (leave || !trips.sure)
    return page(
      <div className="tgrid homewait" role="status" aria-label={t("Loading…")}>
        <div className="tcard ghost" />
      </div>,
      "wide",
    );
  const nobody = !lists.mine.length && !lists.archived.length && !(isHost && trips.siteKnown);
  if (nobody && answer && !answer.online) return page(<NoConnection onAgain={trips.startOver} />);
  if (nobody && !isHost)
    return page(
      <>
        {needsKey(host) && <HostSignIn host={host} />}
        {host.unclaimed && <Unclaimed />}
        <Intro>
          <GetIn reason="home" below />
        </Intro>
        <Foot />
      </>,
      "welcome",
    );
  return page(
    <>
      <YourTrips host={host} isHost={isHost} trips={trips} act={act} {...ways} />
      <Foot />
      {actions}
    </>,
    "wide",
  );
}

/** A site that was just put online: for the one who did. */
function Unclaimed() {
  const t = useT();
  return (
    <p className="note" id="unclaimed">
      {t("Did you just put this site online?")} <a href="/setup">{t("Set it up")}</a>
    </p>
  );
}
/** Signed in as the host, but the passkey is still to be made or checked. */
const needsKey = (host: Host) => host.need === "confirm" || host.need === "create";

/** The frame of every screen here: the logo, which leads to the trips, and the short messages. look: "wide" for lists,
 *  "welcome" for someone in no trip; else narrow, for one step. isHost: with the button to the host's page. */
function Page({
  look,
  isHost,
  onLogo,
  children,
}: {
  look?: "wide" | "welcome";
  isHost: boolean;
  onLogo: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const toast = useApp((s) => s.toastMsg);
  return (
    <div className={`homepage${look ? " wide" : ""}`}>
      <header className="homebar">
        <a href="/#trips" onClick={onLogo} draggable={false}>
          <Logo />
        </a>
        {isHost && (
          <a className="btn" id="host" href="/#host">
            <Icon n="gear" size={18} />
            {t("Admin")}
          </a>
        )}
      </header>
      <main className={look}>{children}</main>
      {/* always there, so that a new message is read out */}
      <div role="status">{toast && <div className="toast">{toast}</div>}</div>
    </div>
  );
}

/** Each link carries the name it leads to as its id: accessibility checkers take a link to "#…" for one that jumps within the
 *  page, and look for what it jumps to. */
function Foot() {
  const t = useT();
  return (
    <footer className="homefoot">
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
  host: tk("Admin"),
  open: tk("Your trips"),
  new: tk("New trip"),
  import: tk("Import a trip"),
  copy: tk("Copy as a new trip"),
};
const SCREENS = Object.keys(TITLES);
const toTrips = () => go("trips");

/** One of SCREENS. detail: what comes after its name in the address (new/when, copy/<id>); more: after that
 *  (host/trip/<id>). */
function NamedScreen({
  screen,
  detail,
  more,
  host,
  isHost,
  wasHost,
  trips,
  act,
  opening,
  onOpen,
  onMore,
}: {
  screen: string;
  detail: string;
  more: string;
  host: Host;
  isHost: boolean;
  wasHost: boolean;
  trips: Trips;
  act: Act;
  opening: string | null;
  onOpen: (trip: HomeItem, at?: string) => void;
  onMore: (id: string) => void;
}) {
  const t = useT();
  useTabTitle(t(screen === "join" && detail ? tk("Join the trip") : TITLES[screen]));
  if (screen === "about")
    return (
      <Step title={t("About this site")} onBack={toTrips}>
        <About heading="h2" />
      </Step>
    );
  if (screen === "join" && !detail)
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
  if (screen === "host") {
    if (!isHost)
      return (
        <Step title={wasHost ? t("You’re signed out as the admin") : t("For the admin")} onBack={toTrips}>
          <HostSignIn host={host} />
        </Step>
      );
    const { mine, others, archived, deleted } = trips.lists;
    return (
      <Admin
        part={detail}
        trip={more}
        host={host}
        trips={[...mine, ...others, ...archived, ...deleted]}
        listed={trips.siteKnown}
        go={go}
        act={act}
        problem={trips.siteFailed ? <SiteProblem trips={trips} /> : null}
        opening={opening}
        onOpen={onOpen}
        onMore={onMore}
        onBack={toTrips}
      />
    );
  }

  // The others are for the host alone: a trip they aren't in, or a new one.
  const aboutOne = screen === "open" || screen === "join";
  const isGuest = !isHost && trips.lists.mine.length > 0; // someone on a trip, who can't make one
  if (isHost && aboutOne && trips.siteFailed) return <SiteProblem trips={trips} />;
  if (
    host.loading ||
    (isHost && aboutOne && !(trips.siteKnown && trips.answer)) ||
    ((screen === "copy" || (!isHost && !aboutOne && !isGuest)) && !trips.answer)
  )
    return <p className="status">{t("Loading…")}</p>;
  if (isGuest && !aboutOne)
    return (
      <Step
        title={t("Only the admin makes trips")}
        lead={t("Want a trip of your own? Ask whoever runs this site.")}
        onBack={toTrips}
      >
        {null}
      </Step>
    );
  if (!isHost)
    return (
      <Step
        title={aboutOne ? t("For the admin") : t("Only the admin makes trips")}
        lead={aboutOne ? undefined : t("The admin is whoever runs this site.")}
        onBack={toTrips}
      >
        <HostSignIn host={host} />
      </Step>
    );
  if (aboutOne) {
    const trip = trips.lists.byId.get(detail) ?? [...trips.lists.byId.values()].find((x) => x.slug === detail);
    if (!trip || trip.status === "deleted" || screen === "open")
      return <OpenTrip key={detail} trip={trip} lookAgain={trips.loadSite} onBack={toTrips} />;
    if (trip.elsewhere)
      return (
        <JoinTrip
          key={trip.id}
          trip={trip}
          name={trips.lists.mine[0]?.person}
          onActive={trips.loadSite}
          onBack={() => history.back()}
        />
      );
    return (
      <Step title={t("You’re in “{title}”", { title: nameOf(trip) })} onBack={toTrips}>
        <a className="btn primary big" href={`/${trip.slug}/`}>
          {t("Open the trip")}
        </a>
      </Step>
    );
  }
  const onHome = () => {
    trips.refresh();
    toTrips();
  };
  if (screen === "new") return <NewTrip step={detail} go={go} onHome={onHome} known={trips.lists.mine[0]?.person} />;
  if (screen === "import") return <BringIn onHome={onHome} />;
  const source = trips.lists.byId.get(detail);
  if (source && !source.elsewhere) return <CopyTrip key={source.id} trip={source} onHome={onHome} />;
  return (
    <Step title={t("This trip isn’t open on this device")} onBack={toTrips}>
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
      lead={knowsTrips ? undefined : t("No trip is saved on this device yet, so this needs a connection.")}
      onBack={() => history.back()}
    >
      <button type="button" className="btn primary big" onClick={onAgain}>
        {t("Try again")}
      </button>
    </Step>
  );
}

/* ---------- the trips ---------- */

/** Someone signed out of a trip and came here from it (data/end.ts): say so once. */
function sayWhatWasLeft() {
  const name = takeLeftTrip();
  if (name) useApp.getState().toast(t("Signed out of “{title}”", { title: name }));
}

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

/** For the host: why the list of all trips can't be shown. */
function SiteProblem({ trips: { siteFailed, loadSite } }: { trips: Trips }) {
  const t = useT();
  if (!siteFailed) return null;
  return (
    <LoadProblem cls="pwrong" role="alert" onAgain={loadSite}>
      {t("The site’s other trips can’t be shown.")} {siteFailed}
    </LoadProblem>
  );
}

/** The trips of this phone: those under way as cards, the coming ones as lines, the past ones folded away with the archived
 *  ones. For the host also the others of the site, and the deleted ones. opening: the one that is being opened. */
function YourTrips({
  host,
  isHost,
  trips,
  act,
  opening,
  onOpen,
  onMore,
}: {
  host: Host;
  isHost: boolean;
  trips: Trips;
  act: Act;
  opening: string | null;
  onOpen: (trip: HomeItem) => void;
  onMore: (id: string) => void;
}) {
  const t = useT();
  const { answer, lists, siteFailed, siteKnown, load } = trips;
  const { mine, others, archived, deleted } = lists;
  const { big, coming, over } = inParts([...mine, ...archived]);
  const offline = !!answer && !answer.online;
  const someAway = offline && [...mine, ...others, ...archived].some(isAway);
  const more = (trip: HomeItem) => (isHost || trip.role === "owner" ? () => onMore(trip.id) : undefined);
  return (
    <>
      <div className="homehead">
        <h1>{!mine.length && others.length > 0 ? t("Trips on this site") : t("Your trips")}</h1>
        {isHost && mine.length + others.length > 0 && (
          <a className="btn primary" id="newTrip" href="/#new">
            <Icon n="plus" size={20} sw={2.4} />
            {t("New trip")}
          </a>
        )}
      </div>
      {offline && (
        <LoadProblem cls="offnote" role="status" onAgain={load}>
          {someAway ? t("No connection.") : t("No connection. These trips are saved on this device.")}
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
      {big.length > 0 && (
        <ul className="tgrid">
          {big.map((trip, i) => (
            <TripCard
              key={trip.id}
              trip={trip}
              first={i === 0 && big.length !== 2}
              offline={offline}
              onMore={more(trip)}
            />
          ))}
        </ul>
      )}
      {coming.length > 0 && (
        <section className="coming">
          <h2>{t("Coming up")}</h2>
          <ul className="tlines">
            {coming.map((trip) => (
              <DatedLine key={trip.id} trip={trip} offline={offline} onMore={more(trip)} />
            ))}
          </ul>
        </section>
      )}
      {others.length > 0 && (
        <section className="others">
          {mine.length > 0 && <h2>{t("Other trips on this site")}</h2>}
          <p>
            {mine.length > 0
              ? t("You’re not in these. As the admin you can open and manage them, and join one if you go along.")
              : t(
                  "You’re not in a trip yet. As the admin you can open and manage them all, and join one if you go along.",
                )}
          </p>
          <ul className="tgrid">
            {others.map((trip) => (
              <TripCard
                key={trip.id}
                trip={trip}
                first={!mine.length && others.length === 1}
                offline={offline}
                busy={opening === trip.id}
                onOpen={() => onOpen(trip)}
                onMore={() => onMore(trip.id)}
              />
            ))}
          </ul>
        </section>
      )}
      {isHost && !mine.length && !others.length && (siteKnown || siteFailed) && <FirstTrip />}
      {over.length > 0 && (
        <details className="tfold" id="past" open={!big.length && !others.length}>
          <summary>
            <h2>{t("Past trips")}</h2> <span className="small">{over.length}</span>
          </summary>
          <ul className="tlines">
            {over.map((trip) => (
              <DatedLine
                key={trip.id}
                trip={trip}
                offline={offline}
                busy={opening === trip.id}
                onOpen={() => onOpen(trip)}
                onMore={more(trip)}
              />
            ))}
          </ul>
        </details>
      )}
      <div className="homeacts">
        <a className="btn" href="/#join">
          {t("Join with a code")}
        </a>
        {isHost && (
          <a className="btn" href="/#import">
            <Icon n="bag" size={20} />
            {t("Import a trip")}
          </a>
        )}
      </div>
      <SiteProblem trips={trips} />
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

/** For the host, in place of the cards: there is no trip at all. */
function FirstTrip() {
  const t = useT();
  return (
    <div className="firsttrip">
      <Scene color="var(--accent)" />
      <h2>{t("Where are you going?")}</h2>
      <p>{t("Make a map for your trip, fill it together, and take it along offline.")}</p>
      <a className="btn primary big" href="/#new">
        {t("Make the first trip")}
      </a>
    </div>
  );
}

/** A deleted trip: until when it can be brought back, and the button for it. */
function DeletedTrip({ trip, act }: { trip: HomeItem; act: Act }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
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
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await act(() => site.setStatus(trip.id, "active"), t("“{title}” is back", { title: name }));
          setBusy(false);
        }}
      >
        {t("Bring back")}
      </button>
    </TripLine>
  );
}
