// The admin's first page: the site in numbers, what needs them, the trips that were used last, and what happened lately.
import { useState, type ReactNode } from "react";
import { t as tt, tn, useT } from "../../../i18n";
import { count, megabytes } from "../../admin/numbers";
import type { Host } from "../../people";
import { withNames } from "../../people/ui";
import { site } from "../api";
import { nameOf } from "../cards";
import type { Act } from "../TripActions";
import type { HomeItem } from "../useTrips";
import { isKnown, type Numbers } from "./numbers";
import { mattersOf, type Matter } from "./attention";
import { findTrips } from "./find";
import { Failed, Figure, LogLines, TripLines, pageOf } from "./parts";
import type { AdminProps } from "./props";

const FIRST = 5; // of each list here; the rest is one press away

/** What a matter says. */
function said(matter: Matter): ReactNode {
  if (matter.kind === "onePasskey")
    return tt("You have one passkey. Add another on a second device, so that losing one doesn’t lock you out.");
  const names = { title: nameOf(matter.trip) };
  switch (matter.kind) {
    case "unreachable":
      return withNames(
        tt("“{title}” can’t be reached right now. Its data is safe; look again in a few minutes."),
        names,
      );
    case "noOwner":
      return withNames(
        tt("Nobody in “{title}” can manage it: no owner has a passkey, and no invitation waits."),
        names,
      );
    case "importing":
      return withNames(
        tt("An import into “{title}” has not finished. Until then nobody can change anything there."),
        names,
      );
    case "full":
      return withNames(tt("“{title}” is {n}% full.", { n: matter.n }), names);
    case "refused":
      return withNames(
        tn(
          matter.n,
          "{n} device was refused in “{title}” this week: someone has as many as they may.",
          "{n} devices were refused in “{title}” this week: someone has as many as they may.",
        ),
        names,
      );
    case "erased":
      return withNames(
        matter.n
          ? tn(matter.n, "“{title}” is erased for good in {n} day.", "“{title}” is erased for good in {n} days.")
          : tt("“{title}” is being erased."),
        names,
      );
    case "over":
      return withNames(tt("“{title}” is long over. Archived, everyone can still look at it."), names);
  }
}

/** One thing to look at, with a way to do something about it. */
function MatterLine({ matter, act }: { matter: Matter; act: Act }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { kind } = matter;
  if (kind === "onePasskey")
    return (
      <li className={kind}>
        <span>{said(matter)}</span>
        <a className="btn small-btn" href="/#host/access">
          {t("Add a passkey…")}
        </a>
      </li>
    );
  const { trip } = matter;
  const name = nameOf(trip);
  return (
    <li className={kind}>
      <span>{said(matter)}</span>
      {kind === "over" ? (
        <button
          type="button"
          className="btn small-btn"
          aria-label={t("Archive {name}", { name })}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await act(() => site.setStatus(trip.id, "archived"), t("“{title}” is archived", { title: name }));
            setBusy(false);
          }}
        >
          {t("Archive")}
        </button>
      ) : (
        <a className="btn small-btn" href={pageOf(trip.id)} aria-label={t("Have a look: {name}", { name })}>
          {t("Have a look")}
        </a>
      )}
    </li>
  );
}

/** What needs the admin, or that nothing does. */
function Matters({ matters, act }: { matters: Matter[]; act: Act }) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (!matters.length) return <p className="allwell">{t("Nothing needs you right now.")}</p>;
  return (
    <>
      <ul className="matters">
        {(all ? matters : matters.slice(0, FIRST)).map((matter) => (
          <MatterLine key={`${matter.kind} ${"trip" in matter ? matter.trip.id : ""}`} matter={matter} act={act} />
        ))}
      </ul>
      {!all && matters.length > FIRST && (
        <button type="button" className="linkish" onClick={() => setAll(true)}>
          {t("Show all {n}", { n: count(matters.length) })}
        </button>
      )}
    </>
  );
}

const sum = (known: Numbers[], key: "people" | "places" | "photos" | "bytes" | "changes") =>
  known.reduce((all, numbers) => all + numbers[key], 0);

export function OverviewPart({ host, trips, problem, overview, numbersOf, act, onMore }: AdminProps & { host: Host }) {
  const t = useT();
  const open = trips.filter((trip) => trip.status !== "deleted");
  const known = open.map((trip) => numbersOf(trip.id)).filter(isKnown);
  const { answer, failed } = overview;
  const byId = new Map(trips.map((trip) => [trip.id, trip]));
  const lately = findTrips(trips, numbersOf, { query: "", state: "active", order: "active" });
  /** While the trips are being asked, what is known so far; a dash before that. */
  const figure = (n: number | string) => (answer || !open.length ? n : "–");
  return (
    <>
      {problem}
      {failed && <Failed text={failed} onAgain={overview.load} />}
      <section className="adminpart" aria-label={t("The site in numbers")}>
        <div className="figures" aria-busy={!answer || answer.waiting > 0}>
          <Figure n={count(open.length)} label={tn(open.length, "trip", "trips")} />
          <Figure n={figure(count(sum(known, "people")))} label={t("people")} />
          <Figure n={figure(count(sum(known, "places")))} label={t("places")} />
          <Figure n={figure(count(sum(known, "photos")))} label={t("photos")} />
          <Figure n={figure(count(sum(known, "changes")))} label={t("changes this week")} />
          <Figure n={figure(megabytes(sum(known, "bytes")))} label={t("stored")} />
        </div>
        {answer && answer.waiting > 0 && (
          <p className="small" role="status">
            {t("Asking the trips… {n} to go", { n: count(answer.waiting) })}
          </p>
        )}
      </section>
      <div className="adminparts">
        <div>
          <section className="adminpart">
            <h2>{t("Needs your attention")}</h2>
            {answer ? (
              <Matters matters={mattersOf(trips, numbersOf, answer.passkeys)} act={act} />
            ) : (
              !failed && <p className="allwell">{t("Loading…")}</p>
            )}
          </section>
          <section className="adminpart">
            <div className="parthead">
              <h2>{t("Trips")}</h2>
              <a href="/#host/trips">{t("All trips")}</a>
            </div>
            {lately.length > 0 ? (
              <TripLines trips={lately.slice(0, FIRST)} numbersOf={numbersOf} onMore={onMore} />
            ) : (
              <p className="allwell">{t("There is no trip yet.")}</p>
            )}
            <a className="btn" href="/#new">
              {t("New trip")}
            </a>
          </section>
        </div>
        <section className="adminpart">
          <div className="parthead">
            <h2>{t("What happened lately")}</h2>
            <a href="/#host/log">{t("The whole log")}</a>
          </div>
          <div className="pblock">
            <LogLines
              rows={host.log.slice(0, 2 * FIRST)}
              nameOf={(id) => (byId.has(id) ? nameOf(byId.get(id) as HomeItem) : undefined)}
            />
          </div>
          {answer && (
            <p className="small">
              {tn(
                answer.devices,
                "You’re signed in as the admin on {n} device.",
                "You’re signed in as the admin on {n} devices.",
              )}{" "}
              <a href="/#host/access">{t("Look at them")}</a>
            </p>
          )}
        </section>
      </div>
    </>
  );
}
