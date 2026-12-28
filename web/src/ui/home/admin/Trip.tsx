// The admin's page about one trip: how it is, who is in it, what can be done with it, and what happened in it. What
// belongs into the trip itself (people, settings, history) is done there: the buttons open it at the right screen.
import { useCallback, useEffect, useRef, useState } from "react";
import { tn, useT } from "../../../i18n";
import { count, megabytes } from "../../admin/numbers";
import { Icon, type IconName } from "../../icons";
import { useOnline } from "../../bits";
import { why } from "../../people/api";
import { focusLost } from "../../people/focus";
import { ago, until } from "../../people/ui";
import { TRASH_DAYS, site } from "../api";
import { factsOf, nameOf } from "../cards";
import { Scene, colorOf } from "../Scene";
import { Step } from "../Step";
import { TripActions } from "../TripActions";
import type { HomeItem } from "../useTrips";
import { adminApi, type Line, type TripDetails, type TripPerson } from "./api";
import { isKnown, type Numbers } from "./numbers";
import { FULL, mattersOf } from "./attention";
import { MatterLine } from "./Matters";
import { Door, Failed, Figure, LogLines, PersonLine, ShowAll, manages, peopleSaid } from "./parts";
import type { AdminProps } from "./props";

const FEW = 8; // people, before "Show all"
const LATELY = 12; // lines of what happened; the history in the trip has all

function People({
  people,
  ...door
}: { people: TripPerson[] } & Pick<AdminProps, "opening" | "onOpen"> & { trip: HomeItem }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="whodid" id="tripPeople" tabIndex={-1}>
        {(all ? people : people.slice(0, FEW)).map((person) => (
          <PersonLine key={person.id} person={person} {...door} />
        ))}
      </ul>
      {!all && people.length > FEW && <ShowAll n={people.length} of="tripPeople" onShow={() => setAll(true)} />}
    </>
  );
}

function InNumbers({ numbers }: { numbers: Numbers }) {
  const t = useT();
  const { places, photos, changes, bytes, limit, people, here = 0, changed_at } = numbers;
  return (
    <>
      <div className="figures">
        <Figure n={count(people)} label={peopleSaid(people, here)} />
        <Figure n={count(places)} label={tn(places, "place", "places")} />
        <Figure n={count(photos)} label={tn(photos, "photo", "photos")} />
        <Figure n={count(changes)} label={t("changes this week")} />
      </div>
      <p className="small">
        {t("This trip uses {used} of the {max} it may.", { used: megabytes(bytes), max: megabytes(limit) })}{" "}
        {changed_at ? t("Last change: {when}", { when: ago(changed_at) }) : ""}
      </p>
      <div className={`meter${bytes > FULL * limit ? " full" : ""}`} aria-hidden="true">
        <i style={{ width: `${Math.min(100, (bytes / limit) * 100)}%` }} />
      </div>
    </>
  );
}

/** For one that was deleted: until when it can be brought back. */
function Deleted({ trip, act }: { trip: HomeItem; act: AdminProps["act"] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const name = nameOf(trip);
  return (
    <section className="adminpart">
      <p>
        {t("Deleted {when}. It can be brought back until {until}; then it is erased for good.", {
          when: ago(trip.deleted_at),
          until: until((trip.deleted_at || 0) + TRASH_DAYS * 86_400_000),
        })}
      </p>
      <button
        type="button"
        className="btn primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await act(() => site.setStatus(trip.id, "active"), t("“{title}” is back", { title: name }));
          setBusy(false);
        }}
      >
        {t("Bring back")}
      </button>
    </section>
  );
}

export function TripPart({
  trip,
  overview: { heard },
  numbersOf,
  opening,
  onOpen,
  act,
  go,
  onBack,
}: AdminProps & { trip: HomeItem; go: (hash: string) => void; onBack: () => void }) {
  const t = useT();
  const { id, status } = trip;
  const isDeleted = status === "deleted";
  const [details, setDetails] = useState<TripDetails | null>(null);
  const [log, setLog] = useState<Line[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => {
    let over = false;
    setFailed(null);
    if (!isDeleted)
      adminApi.trip(id).then(
        (got) => {
          if (over) return;
          setDetails(got);
          if (got.people) heard(id, got.numbers!);
        },
        (e) => !over && setFailed(why(e)),
      );
    adminApi.activity({ trip: id }).then(
      (got) => !over && setLog(got.rows),
      () => {}, // what is missing then is only the list at the end
    );
    return () => {
      over = true;
    };
  }, [id, isDeleted, heard]);
  const [done, setDone] = useState(0); // what was done here: an invitation for the owner changes what is said above
  useEffect(load, [load, status, done]);
  useOnline(load);
  // Deleted or brought back: the button that did it is gone with its part of the page.
  const was = useRef(status);
  useEffect(() => {
    if (was.current === status) return;
    was.current = status;
    if (focusLost()) document.querySelector<HTMLElement>(".homepage h1")?.focus({ preventScroll: true });
  }, [status]);
  const now = details?.numbers;
  // (that it can't be reached, or was deleted, is said below)
  const matters = mattersOf([trip], () => now ?? numbersOf(id), undefined).filter(
    ({ kind }) => kind !== "unreachable" && kind !== "erased",
  );

  const numbers = details?.numbers ?? numbersOf(id);
  const unreachable = !!details && !details.people;
  const facts = factsOf(trip);
  const ways = { opening, onOpen };
  const manage = (icon: IconName, at: string, text: string) => (
    <li>
      <Door trip={trip} at={at} {...ways}>
        <Icon n={icon} size={20} />
        {text}
      </Door>
    </li>
  );
  return (
    <Step title={nameOf(trip) || t("A trip")} onBack={onBack}>
      <div className="triphead">
        <Scene kind={trip.preset} color={colorOf(trip)} />
        <div>
          {facts && <p>{facts}</p>}
          <p className="small">
            <bdi dir="ltr">{`${location.host}/${trip.slug}/`}</bdi>
            {status === "archived" && ` · ${t("Archived")}`}
            {!isDeleted && ` · ${trip.elsewhere ? t("You’re not in it") : t("You’re in it")}`}
          </p>
          {!isDeleted && (
            <Door trip={trip} at="" cls="btn primary" {...ways}>
              {opening === id ? t("Opening…") : t("Open the trip")}
            </Door>
          )}
        </div>
      </div>
      {matters.length > 0 && (
        <ul className="matters">
          {matters.map((matter) => (
            <MatterLine key={matter.kind} matter={matter} act={act} here />
          ))}
        </ul>
      )}
      {isDeleted && <Deleted trip={trip} act={act} />}
      {failed && <Failed text={failed} onAgain={load} />}
      {unreachable && (
        <Failed text={t("This trip can’t be reached right now. What you see may be old.")} onAgain={load} />
      )}
      {!isDeleted && (
        <div className="adminparts">
          <div>
            <section className="adminpart">
              <h2>{t("In numbers")}</h2>
              {isKnown(numbers) ? (
                <InNumbers numbers={numbers} />
              ) : (
                !failed && !unreachable && <p className="allwell">{t("Loading…")}</p>
              )}
            </section>
            {details?.people && (
              <section className="adminpart">
                <h2>{t("People")}</h2>
                <People people={details.people} trip={trip} {...ways} />
              </section>
            )}
          </div>
          <div>
            {manages(trip) && (
              <section className="adminpart">
                <h2>{t("In the trip")}</h2>
                <ul className="tmenu panel">
                  {manage("people", "#people", t("Invite, change and remove people"))}
                  {manage("clock", "#history", t("The history: who changed what"))}
                  {trip.elsewhere && manage("gear", "#settings", t("Settings"))}
                </ul>
              </section>
            )}
            <section className="adminpart">
              <h2>{t("Manage the trip")}</h2>
              <TripActions trip={trip} isHost inPage go={go} act={act} onClose={() => setDone((n) => n + 1)} />
            </section>
          </div>
        </div>
      )}
      {log.length > 0 && (
        <section className="adminpart">
          <h2>{t("What happened lately")}</h2>
          <div className="pblock">
            <LogLines rows={log} most={LATELY} about={trip.name} {...ways} />
          </div>
        </section>
      )}
    </Step>
  );
}
