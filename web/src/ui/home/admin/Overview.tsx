// The admin's first page: the site in numbers, what needs them, the trips that were used last, and what happened lately.
import { useCallback, useEffect, useState } from "react";
import { tn, useT } from "../../../i18n";
import { count, megabytes } from "../../admin/numbers";
import { useFocusAfterRow } from "../../people/focus";
import type { Act } from "../TripActions";
import { useOnline } from "../../bits";
import { why } from "../../people/api";
import { adminApi, type Line } from "./api";
import { isKnown, type Numbers } from "./numbers";
import { mattersOf, type Matter } from "./attention";
import { MatterLine } from "./Matters";
import { findTrips } from "./find";
import { Failed, Figure, LogLines, ShowAll, TripLines, peopleSaid } from "./parts";
import type { AdminProps } from "./props";

const FIRST = 5; // of each list here; the rest is one press away

/** What needs the admin, or that nothing does. */
function Matters({ matters, act }: { matters: Matter[]; act: Act }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const noteFocus = useFocusAfterRow(matters, "attention"); // (one that is dealt with goes)
  if (!matters.length) return <p className="allwell">{t("Nothing needs you right now.")}</p>;
  return (
    <>
      <ul className="matters" id="matters" tabIndex={-1} onFocus={noteFocus}>
        {(all ? matters : matters.slice(0, FIRST)).map((matter) => (
          <MatterLine key={`${matter.kind} ${"trip" in matter ? matter.trip.id : ""}`} matter={matter} act={act} />
        ))}
      </ul>
      {!all && matters.length > FIRST && <ShowAll n={matters.length} of="matters" onShow={() => setAll(true)} />}
    </>
  );
}

const sum = (known: Numbers[], key: "people" | "places" | "photos" | "bytes" | "changes" | "here") =>
  known.reduce((all, numbers) => all + (numbers[key] || 0), 0);

/** The newest lines of the log: what people did in the trips, and what the admin did. */
function Lately({ trips, opening, onOpen }: Pick<AdminProps, "trips" | "opening" | "onOpen">) {
  const t = useT();
  const [rows, setRows] = useState<Line[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => {
    adminApi.activity({}).then(
      (got) => {
        setRows(got.rows);
        setFailed(null);
      },
      (e) => setFailed(why(e)),
    );
  }, []);
  useEffect(load, [load]);
  useOnline(load);
  if (failed && !rows) return <Failed text={failed} onAgain={load} />;
  if (!rows?.length) return <p className="allwell">{rows ? t("Nothing happened yet.") : t("Loading…")}</p>;
  return (
    <div className="pblock">
      <LogLines rows={rows} most={2 * FIRST} trips={trips} opening={opening} onOpen={onOpen} />
    </div>
  );
}

export function OverviewPart({
  trips,
  listed,
  problem,
  overview,
  numbersOf,
  act,
  onMore,
  opening,
  onOpen,
}: AdminProps) {
  const t = useT();
  const open = trips.filter((trip) => trip.status !== "deleted");
  const known = open.map((trip) => numbersOf(trip.id)).filter(isKnown);
  const [people, places, photos] = (["people", "places", "photos"] as const).map((key) => sum(known, key));
  const { answer, failed } = overview;
  const lately = findTrips(trips, numbersOf, { query: "", state: "active", order: "active" });
  /** While the trips are being asked, what is known so far; a dash before that. */
  const figure = (n: number | string) => (answer && listed ? n : "–");
  return (
    <>
      {problem}
      {failed && <Failed text={failed} onAgain={overview.load} />}
      <section className="adminpart" aria-label={t("The site in numbers")}>
        <div className="figures" aria-busy={!answer || answer.waiting > 0}>
          <Figure n={listed ? count(open.length) : "–"} label={tn(open.length, "trip", "trips")} />
          <Figure n={figure(count(people))} label={peopleSaid(people, answer && listed ? sum(known, "here") : 0)} />
          <Figure n={figure(count(places))} label={tn(places, "place", "places")} />
          <Figure n={figure(count(photos))} label={tn(photos, "photo", "photos")} />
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
            <h2 id="attention" tabIndex={-1}>
              {t("Needs your attention")}
            </h2>
            {answer && listed ? (
              <Matters matters={mattersOf(trips, numbersOf, answer.passkeys)} act={act} />
            ) : (
              <p className="allwell">{failed || problem ? t("Not known right now.") : t("Loading…")}</p>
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
              <p className="allwell">
                {listed ? t("There is no trip yet.") : problem ? t("Not known right now.") : t("Loading…")}
              </p>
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
          <Lately trips={trips} opening={opening} onOpen={onOpen} />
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
