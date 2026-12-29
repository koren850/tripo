// Settings → Stats and storage.
import { useCallback, useEffect, useState } from "react";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { people, type Stats } from "../../data/sync";
import { catName, catOf } from "../../lib/places";
import { locale, tn, useT } from "../../i18n";
import { useOnline } from "../bits";
import { Icon, type IconName } from "../icons";
import { tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import { lastDays } from "./days";
import { apart, count, megabytes } from "./numbers";

/** "3 May, 14:05" */
const moment = (ms: number) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** The numbers by category, as the app shows the places: those of a category that is gone are with the first one. */
function byCategory(cats: Stats["cats"]) {
  const sums = new Map<string, Stats["cats"][number]>();
  for (const { cat, n, done } of cats) {
    const key = catOf(cat);
    const sum = sums.get(key) || { cat: key, n: 0, done: 0 };
    sums.set(key, { cat: key, n: sum.n + n, done: sum.done + (done || 0) });
  }
  return [...sums.values()].sort((a, b) => b.n - a.n);
}

/** How many places there are, by what is said of them and by category. */
function PlaceNumbers({ stats: { places, cats } }: { stats: Stats }) {
  const t = useT();
  const card = (n: number, label: string, icon?: IconName) => (
    <div>
      <b>{count(n ?? 0)}</b>
      <span>
        {icon && <Icon n={icon} size={14} solid={icon === "star"} />} {label}
      </span>
    </div>
  );
  return (
    <section>
      <h3>{t("Places")}</h3>
      <div className="cards">
        {card(places.total, t("places"))}
        {card(places.done, t("been there"), "check")}
        {card(places.must, t("recommended"), "star")}
        {card(places.to_book, t("to book"))}
        {card(places.booked, t("booked"))}
        {places.assistant > 0 && card(places.assistant, t("Assistant’s picks"), "spark")}
      </div>
      <div className="tablebox">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("Category")}</th>
              <th scope="col" className="n">
                {t("places")}
              </th>
              <th scope="col" className="n">
                {t("been there")}
              </th>
            </tr>
          </thead>
          <tbody>
            {byCategory(cats).map(({ cat, n, done }) => (
              <tr key={cat}>
                <td>
                  <bdi>{catName(cat)}</bdi>
                </td>
                <td className="n">{count(n)}</td>
                <td className="n">{count(done)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Who is on the trip: how much they changed, their devices, and when they were last here. Two lines for each, because
 *  four columns don't fit a phone. */
function PeopleNumbers({ stats }: { stats: Stats }) {
  const t = useT();
  const editsOf = new Map(stats.edits.map((edits) => [edits.who_id, edits]));
  return (
    <section>
      <h3>{t("People")}</h3>
      <ul className="whodid">
        {stats.people.map((person) => {
          const edits = editsOf.get(person.id);
          const isAssistant = person.role === "assistant"; // it has no devices, so its last change counts
          const last = isAssistant ? edits?.last : person.last_active;
          return (
            <li key={person.id}>
              <b>
                <bdi>{person.name}</bdi>
              </b>
              <span>
                {tn(edits?.changes || 0, "{n} change", "{n} changes", { n: count(edits?.changes || 0) })}
                {edits?.added ? ` · ${tn(edits.added, "{n} added", "{n} added", { n: count(edits.added) })}` : ""}
              </span>
              <small>
                {!isAssistant &&
                  `${t("{n} of {max} devices", { n: count(person.devices), max: count(person.max_devices) })} · `}
                {last ? t("last active {when}", { when: apart(moment(last)) }) : t("not here yet")}
              </small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The changes of the last two weeks, a bar for each day. */
function DayNumbers({ stats }: { stats: Stats }) {
  const t = useT();
  const days = lastDays(stats.days, Date.now());
  const most = Math.max(...days.map((day) => day.changes));
  const total = sum(days.map((day) => day.changes));
  const signIns = sum(days.map((day) => day.signins || 0));
  const refused = sum(days.map((day) => day.blocked || 0));
  const format = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", timeZone: "UTC" });
  const nameOf = (day: string) => format.format(Date.parse(day));
  const first = nameOf(days[0].day);
  const last = nameOf(days[days.length - 1].day);
  const busiest = days.find((day) => day.changes === most)!;
  const inWords = most
    ? t("Changes on each day from {first} to {last}. The most were {n}, on {day}.", {
        first,
        last,
        n: count(most),
        day: nameOf(busiest.day),
      })
    : t("No changes from {first} to {last}.", { first, last });
  return (
    <section>
      <h3>{t("Last 14 days")}</h3>
      {most > 0 && <p className="small most">{t("Most in one day: {n}", { n: count(most) })}</p>}
      <div className="bars" role="img" aria-label={inWords}>
        {days.map(({ day, changes, blocked }) => (
          <i
            key={day}
            className={blocked ? "blk" : changes ? "" : "none"}
            style={{ height: `${(changes / (most || 1)) * 100}%` }}
            title={`${nameOf(day)}: ${count(changes)}`}
          />
        ))}
      </div>
      <p className="small ends" aria-hidden="true">
        <bdi>{first}</bdi>
        <bdi>{last}</bdi>
      </p>
      <p className="small">
        {[
          tn(total, "{n} change", "{n} changes", { n: count(total) }),
          tn(signIns, "{n} sign-in", "{n} sign-ins", { n: count(signIns) }),
          tn(refused, "{n} refused device", "{n} refused devices", { n: count(refused) }),
        ].join(" · ")}
      </p>
    </section>
  );
}

/** Numbers about the trip: places, who is active and how much they changed, changes per day, storage. */
export function StatsBody() {
  const t = useT();
  const tick = useApp((s) => s.peopleTick);
  const lastSync = useApp((s) => s.lastSync);
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false); // "Make room…" was pressed
  const { busy, problem, run } = useWork();
  const load = useCallback(
    () =>
      people
        .stats()
        .then((now) => {
          setStats(now);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    load();
  }, [load, tick, lastSync]);
  useOnline(load);
  /** Remove what is only kept to be brought back. */
  const makeRoom = () =>
    run(async () => {
      const { freed } = await sure(tripKeys(HERE.id), people.freeSpace);
      useApp.getState().toast(t("{size} are free again", { size: megabytes(freed) }));
      setAsking(false);
      await load();
    });
  if (failed)
    return (
      <div className="status">
        {navigator.onLine ? t("That didn’t work.") : t("This needs a connection.")}{" "}
        <button type="button" className="linkish" onClick={load}>
          {t("Try again")}
        </button>
      </div>
    );
  if (!stats) return <div className="status">{t("Loading…")}</div>;
  return (
    <div className="stats">
      <PlaceNumbers stats={stats} />
      <PeopleNumbers stats={stats} />
      <DayNumbers stats={stats} />
      <h3>{t("Storage")}</h3>
      <p className="small">
        {t("This trip uses {used} of the {max} it may.", {
          used: megabytes(stats.bytes),
          max: megabytes(stats.limit),
        })}{" "}
        {tn(stats.photos, "{n} photo", "{n} photos", { n: count(stats.photos) })}
      </p>
      <div className="meter" aria-hidden="true">
        <i style={{ width: `${Math.min(100, (stats.bytes / stats.limit) * 100)}%` }} />
      </div>
      {stats.bytes > 0.8 * stats.limit && (
        <p className="small warn" id="nearlyFull">
          {t(
            "The trip is nearly full. When it is, the oldest versions in the history make room by themselves, and then nothing new can be added.",
          )}
        </p>
      )}
      {asking ? (
        <div className="rollbox">
          <p>
            {t(
              "Deleted places, older versions of every place and of the trip info, and the photos only they show are removed for good: they can’t be brought back. What is on the map now stays, and so does the list of who changed what.",
            )}
          </p>
          <Wrong text={problem} />
          <div className="row">
            <button type="button" className="btn danger" id="roomYes" disabled={busy} onClick={makeRoom}>
              {t("Remove them for good")}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn" id="room" onClick={() => setAsking(true)}>
          {t("Make room…")}
        </button>
      )}
      <p className="small">
        {t("Daily requests (free plan: 100,000 a day) are shown in the Cloudflare dashboard, not here.")}
      </p>
    </div>
  );
}
