// The page at "/": the trips of this phone, and for the host all trips of the site. Someone who is in one trip only goes
// straight there; someone who is in none sees how to get in, the same for everybody. The screens behind it are named in
// the address after "#", so that the phone's back button works: new, import, copy/<id>, join, host, about, trips.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BRAND } from "../../../../lib/brand.js";
import { known } from "../../data/here";
import { useApp } from "../../data/store";
import { lang, locale, t as tt, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { HostSecurity, HostSignIn, OwnerRecovery, hostKeys, sure, useHost } from "../people";
import { GetIn } from "../people/GetIn";
import { why } from "../people/api";
import { Dialog } from "../people/sure";
import { ago } from "../people/ui";
import { About } from "./About";
import { TRASH_DAYS, loadTrips, site, tripsHere, type HomeTrip, type SiteTrip } from "./api";
import { BringIn, CopyTrip, DeleteTrip, ExportTrip } from "./Move";
import { NewTrip, Step } from "./NewTrip";
import { COLORS, Scene, colorOf } from "./Scene";
import { byDate, dates, dayAfter, daysBetween, today, when } from "./when";

type Item = HomeTrip & { deleted_at?: number | null; elsewhere?: boolean }; // elsewhere: the host isn't in it on this device
const nameOf = (x: Item) => x.local?.[lang()]?.title || x.name || x.slug || "";

function whenText(x: Item): { text: string; now?: boolean } | null {
  const w = when(x);
  if (w.kind === "now")
    return { text: w.of ? tt("Day {n} of {total}", { n: w.day, total: w.of }) : tt("Now"), now: true };
  if (w.kind === "soon") return { text: w.days === 1 ? tt("Tomorrow") : tn(w.days, "In {n} day", "In {n} days") };
  return w.kind === "past" ? { text: tt("Over") } : null;
}
const facts = (x: Item) =>
  [x.local?.[lang()]?.city || x.city, dates(x, locale())].filter((s) => s && s !== nameOf(x)).join(" · ");

function Card({ x, first, onMore }: { x: Item; first?: boolean; onMore?: () => void }) {
  const t = useT();
  const w = whenText(x);
  const name = nameOf(x);
  const lost = x.status === "unavailable";
  return (
    <li className={`tcard${first ? " first" : ""}`} data-trip={x.id}>
      <a href={x.slug ? `/${x.slug}/` : undefined}>
        <Scene kind={x.preset} color={colorOf(x)} />
        <span className="tbody">
          {w && <span className={`tbadge${w.now ? " now" : ""}`}>{w.text}</span>}
          <b className="tname">{name || t("A trip")}</b>
          {facts(x) && <span className="tfacts">{facts(x)}</span>}
          <span className="tmeta">
            {lost ? (
              t("Can’t be reached right now")
            ) : x.offline?.copy ? (
              <>
                <Icon n="check" size={14} sw={3} />
                {x.offline.map ? t("Places and map work offline") : t("Places work offline")}
              </>
            ) : null}
          </span>
        </span>
      </a>
      {onMore && (
        <button
          type="button"
          className="tmore"
          aria-haspopup="dialog"
          aria-label={t("More for {name}", { name })}
          onClick={onMore}
        >
          <i />
          <i />
          <i />
        </button>
      )}
    </li>
  );
}
function Line({ x, note, onMore, children }: { x: Item; note?: string; onMore?: () => void; children?: ReactNode }) {
  const t = useT();
  const inner = (
    <>
      <Scene kind={x.preset} color={colorOf(x)} />
      <span>
        <b>{nameOf(x)}</b>
        {note && <small>{note}</small>}
      </span>
    </>
  );
  return (
    <li className="tline" data-trip={x.id}>
      {x.slug && !x.elsewhere && x.status !== "deleted" ? <a href={`/${x.slug}/`}>{inner}</a> : <div>{inner}</div>}
      {children}
      {onMore && (
        <button
          type="button"
          className="tmore"
          aria-haspopup="dialog"
          aria-label={t("More for {name}", { name: nameOf(x) })}
          onClick={onMore}
        >
          <i />
          <i />
          <i />
        </button>
      )}
    </li>
  );
}

/** What can be done with one trip. */
function Menu({
  x,
  host,
  onClose,
  go,
  act,
}: {
  x: Item;
  host: boolean;
  onClose: () => void;
  go: (hash: string) => void;
  act: (work: () => Promise<unknown>, done: string) => Promise<boolean>;
}) {
  const t = useT();
  const [open, setOpen] = useState<"export" | "delete" | "owner" | null>(null);
  const owner = x.role === "owner" && !x.elsewhere;
  const name = nameOf(x);
  const row = (icon: Parameters<typeof Icon>[0]["n"], text: string, onClick: () => void, cls = "") => (
    <li>
      <button type="button" className={cls} onClick={onClick}>
        <Icon n={icon} size={20} />
        {text}
      </button>
    </li>
  );
  if (open === "delete")
    return (
      <Dialog title={t("Delete “{title}”?", { title: name })} onClose={onClose}>
        <DeleteTrip
          trip={{ id: x.id, slug: x.slug, name, mayExport: owner }}
          days={TRASH_DAYS}
          onCancel={onClose}
          onDelete={async () => {
            await sure(hostKeys, () => site.remove(x.id));
            await act(async () => {}, t("“{title}” is deleted", { title: name }));
            onClose();
          }}
        />
      </Dialog>
    );
  if (open === "export")
    return (
      <Dialog title={t("Export “{title}”", { title: name })} onClose={onClose}>
        <ExportTrip trip={x} />
        <button type="button" className="btn dlgclose" onClick={onClose}>
          {t("Close")}
        </button>
      </Dialog>
    );
  if (open === "owner")
    return (
      <Dialog title={name} onClose={onClose}>
        <OwnerRecovery trip={{ id: x.id, name }} />
        <button type="button" className="btn dlgclose" onClick={onClose}>
          {t("Close")}
        </button>
      </Dialog>
    );
  const status = (to: "active" | "archived", done: string) => async () => {
    if (await act(() => site.setStatus(x.id, to), done)) onClose();
  };
  return (
    <Dialog title={name} onClose={onClose}>
      <ul className="tmenu">
        {owner && x.slug && (
          <li>
            <a href={`/${x.slug}/#settings`}>
              <Icon n="gear" size={20} />
              {t("Settings")}
            </a>
          </li>
        )}
        {owner &&
          host &&
          x.status !== "unavailable" &&
          row("copy", t("Copy as a new trip"), () => {
            onClose();
            go(`copy/${x.id}`);
          })}
        {owner && row("bag", t("Export as a file"), () => setOpen("export"))}
        {host &&
          (x.status === "archived"
            ? row("undo", t("Make it active again"), status("active", t("“{title}” is active again", { title: name })))
            : row(
                "clock",
                t("Archive: keep it, change nothing"),
                status("archived", t("“{title}” is archived", { title: name })),
              ))}
        {host && row("home", t("The owner can’t get in"), () => setOpen("owner"))}
        {host && row("trash", t("Delete…"), () => setOpen("delete"), "bad")}
      </ul>
      <button type="button" className="btn dlgclose" onClick={onClose}>
        {t("Close")}
      </button>
    </Dialog>
  );
}

const hashNow = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
};
/** The page without a trip: your trips, and the screens to make one or get into one. */
export default function Home() {
  const t = useT();
  const host = useHost();
  const [hash, setHash] = useState(hashNow);
  const [state, setState] = useState<{ online: boolean; trips: HomeTrip[] } | null>(null);
  const [all, setAll] = useState<SiteTrip[] | null>(null);
  const [allFailed, setAllFailed] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const toast = useApp((s) => s.toastMsg);
  const isHost = !host.loading && !host.failed && host.need === null;
  const first = useRef(hash === "");
  const [here] = useState(tripsHere);
  const load = useCallback(async () => setState(await loadTrips()), []);
  const loadAll = useCallback(
    () =>
      site.trips().then(
        (l) => {
          setAll(l);
          setAllFailed(null);
        },
        (e) => setAllFailed(why(e)),
      ),
    [],
  );
  useEffect(() => {
    document.title = BRAND.name;
    load();
    const on = () => setHash(hashNow());
    addEventListener("hashchange", on);
    addEventListener("popstate", on);
    return () => {
      removeEventListener("hashchange", on);
      removeEventListener("popstate", on);
    };
  }, [load]);
  useEffect(() => {
    const again = () => {
      load();
      host.reload();
    };
    addEventListener("online", again);
    return () => removeEventListener("online", again);
  }, [load, host.reload]);
  useEffect(() => {
    if (isHost) loadAll();
  }, [isHost, loadAll]);
  const go = (to: string) => {
    location.hash = to;
  };
  const home = () => {
    load();
    if (isHost) loadAll();
    go("trips");
  };
  const act = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      useApp.getState().toast(done);
      return true;
    } catch (e) {
      if ((e as { code?: string }).code !== "dismissed") useApp.getState().toast(why(e));
      return false;
    } finally {
      load();
      if (isHost) loadAll();
    }
  };

  // One trip, and nothing to manage: that trip. Offline without waiting for an answer.
  const only = state?.trips.length === 1 ? state.trips[0] : null;
  const settled = !!state && (!state.online || !host.loading);
  const leave = first.current && settled && !!only?.slug && (host.need === "signin" || !state.online);
  useEffect(() => {
    if (leave) location.replace(`/${only!.slug}/`);
  }, [leave]); // eslint-disable-line react-hooks/exhaustive-deps

  const lists = useMemo(() => {
    const mine = state?.trips ?? here;
    const byId = new Map<string, Item>(mine.map((x) => [x.id, x]));
    if (isHost)
      for (const s of all || []) {
        const m = byId.get(s.id);
        byId.set(
          s.id,
          m && s.status !== "deleted"
            ? {
                ...m,
                name: m.name || s.name,
                slug: m.slug || s.slug,
                status: m.status === "unavailable" ? m.status : s.status,
              }
            : { ...s, elsewhere: true },
        );
      }
    const list = [...byId.values()];
    const open = list.filter((x) => x.status === "active" || x.status === "unavailable");
    return {
      mine: byDate(open.filter((x) => !x.elsewhere)),
      others: open.filter((x) => x.elsewhere),
      old: byDate(list.filter((x) => x.status === "archived")),
      gone: list.filter((x) => x.status === "deleted").sort((a, b) => (b.deleted_at || 0) - (a.deleted_at || 0)),
      byId,
    };
  }, [state, here, all, isHost]);

  const [screen, ...rest] = hash.split("/");
  const shell = (body: ReactNode, wide = false) => (
    <div className={`homepage${wide ? " wide" : ""}`}>
      <header className="homebar">
        <a
          href="/#trips"
          onClick={() => {
            first.current = false;
          }}
        >
          <img src="/favicon.svg" alt="" width="32" height="32" />
          {BRAND.name}
        </a>
      </header>
      <main>{body}</main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
  if (screen === "about")
    return shell(
      <Step title={t("About")} onBack={() => go("trips")}>
        <About />
      </Step>,
    );
  if (screen === "join")
    return shell(
      <>
        <div className="stepbar">
          <button type="button" className="back" onClick={() => go("trips")}>
            <Icon n="back" size={18} /> {t("Back")}
          </button>
        </div>
        <GetIn reason="home" />
      </>,
    );
  if (screen === "host")
    return shell(
      <Step title={isHost ? t("This site") : t("For the host")} onBack={() => go("trips")}>
        {isHost ? <HostSecurity host={host} /> : <HostSignIn host={host} />}
      </Step>,
    );
  if (["new", "import", "copy"].includes(screen)) {
    const source = screen === "copy" ? lists.byId.get(rest[0]) : undefined;
    if (host.loading || (screen === "copy" && !state)) return shell(<p className="status">{t("Loading…")}</p>);
    if (!isHost)
      return shell(
        <Step
          title={t("Only the host makes trips")}
          lead={t("The host is whoever runs this site.")}
          onBack={() => go("trips")}
        >
          <HostSignIn host={host} />
        </Step>,
      );
    if (screen === "new") return shell(<NewTrip step={rest[0] || ""} go={go} onHome={home} />);
    if (screen === "import") return shell(<BringIn onHome={home} />);
    return shell(
      source && !source.elsewhere ? (
        <CopyTrip key={source.id} trip={source} onHome={home} />
      ) : (
        <Step title={t("This trip isn’t open on this phone")} onBack={() => go("trips")}>
          <p>{t("Only an owner can copy a trip, on a device that is signed in to it.")}</p>
        </Step>
      ),
    );
  }

  if ((!settled && !here.length) || leave)
    return shell(
      <div className="tgrid" aria-busy="true" aria-label={t("Loading…")}>
        <div className="tcard ghost" />
      </div>,
    );
  const { mine, others, old, gone } = lists;
  const nothing = !mine.length && !old.length;
  const hostHint = host.need === "confirm" || host.need === "create";
  const foot = (
    <footer className="homefoot">
      {isHost ? (
        <a href="/#host">{t("Passkeys and log of this site")}</a>
      ) : (
        host.need === "signin" && <a href="/#host">{t("I run this site")}</a>
      )}
      <a href="/#about">{t("About")}</a>
    </footer>
  );

  if (nothing && !isHost && state && !state.online)
    return shell(
      <Step
        title={t("Can’t reach the site right now")}
        lead={
          Object.keys(known()).length ? undefined : t("No trip is saved on this phone yet, so this needs a connection.")
        }
        onBack={() => history.back()}
      >
        <button
          type="button"
          className="btn primary big"
          onClick={() => {
            setState(null);
            load();
            host.reload();
          }}
        >
          {t("Try again")}
        </button>
      </Step>,
    );
  if (nothing && !isHost)
    return shell(
      <>
        {hostHint && <HostSignIn host={host} />}
        <Scene kind="city" color={COLORS[3]} className="hello" />
        <GetIn reason="home" />
        {foot}
      </>,
    );
  const more = (x: Item) => (isHost || x.role === "owner" ? () => setMenu(x.id) : undefined);
  const chosen = menu ? lists.byId.get(menu) : undefined;
  return shell(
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
      {state && !state.online && (
        <p className="offnote" role="status">
          {t("No connection. These trips are saved on this phone.")}{" "}
          <button type="button" className="linkish" onClick={load}>
            {t("Try again")}
          </button>
        </p>
      )}
      {host.failed && state?.online && (
        <p className="offnote" role="alert">
          {host.failed}{" "}
          <button type="button" className="linkish" onClick={host.reload}>
            {t("Try again")}
          </button>
        </p>
      )}
      {hostHint && (
        <div className="hostcard">
          <HostSignIn host={host} />
        </div>
      )}
      {mine.length > 0 ? (
        <ul className="tgrid">
          {mine.map((x, i) => (
            <Card key={x.id} x={x} first={i === 0 && mine.length !== 2} onMore={more(x)} />
          ))}
        </ul>
      ) : (
        isHost && (
          <div className="firsttrip">
            <Scene color={colorOf({ id: "first" })} />
            <h2>{others.length ? t("You’re not in a trip on this phone") : t("Where are you going?")}</h2>
            <p>{t("Make a map for your trip, fill it together, and take it along offline.")}</p>
            <a className="btn primary big" href="/#new">
              {others.length ? t("New trip") : t("Make the first trip")}
            </a>
          </div>
        )
      )}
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
      {allFailed && (
        <p className="pwrong" role="alert">
          {t("The site’s other trips can’t be shown.")} {allFailed}{" "}
          <button type="button" className="linkish" onClick={loadAll}>
            {t("Try again")}
          </button>
        </p>
      )}
      {others.length > 0 && (
        <section>
          <h2>{t("Other trips on this site")}</h2>
          <p className="small">{t("You manage them as the host. To open one, ask its owner for an invitation.")}</p>
          <ul className="tlines">
            {others.map((x) => (
              <Line key={x.id} x={x} note={`/${x.slug}/`} onMore={() => setMenu(x.id)} />
            ))}
          </ul>
        </section>
      )}
      {old.length > 0 && (
        <details className="tfold">
          <summary>
            <h2>{t("Archived")}</h2> <span className="small">{old.length}</span>
          </summary>
          <ul className="tlines">
            {old.map((x) => (
              <Line key={x.id} x={x} note={facts(x) || undefined} onMore={more(x)} />
            ))}
          </ul>
        </details>
      )}
      {gone.length > 0 && (
        <details className="tfold" id="trash">
          <summary>
            <h2>{t("Deleted")}</h2> <span className="small">{gone.length}</span>
          </summary>
          <ul className="tlines">
            {gone.map((x) => {
              const left = daysBetween(today(), dayAfter(today(new Date(x.deleted_at || Date.now())), TRASH_DAYS));
              return (
                <Line
                  key={x.id}
                  x={x}
                  note={
                    left > 0
                      ? tn(left, "Deleted {when} · erased in {n} day", "Deleted {when} · erased in {n} days", {
                          when: ago(x.deleted_at),
                        })
                      : t("Being erased")
                  }
                >
                  <button
                    type="button"
                    className="btn small-btn"
                    aria-label={t("Bring back {name}", { name: nameOf(x) })}
                    onClick={() =>
                      act(() => site.setStatus(x.id, "active"), t("“{title}” is back", { title: nameOf(x) }))
                    }
                  >
                    {t("Bring back")}
                  </button>
                </Line>
              );
            })}
          </ul>
        </details>
      )}
      {foot}
      {chosen && <Menu key={chosen.id} x={chosen} host={isHost} onClose={() => setMenu(null)} go={go} act={act} />}
    </>,
    true,
  );
}
