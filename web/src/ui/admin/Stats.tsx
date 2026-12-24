// Settings → Numbers and storage.
import { useCallback, useEffect, useState } from "react";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { people, type Stats } from "../../data/sync";
import { catName } from "../../lib/places";
import { locale, tn, useT } from "../../i18n";
import { tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";

/** "3 May, 14:05"; a dash for never. */
const fmtDate = (ms: number | null) =>
  ms
    ? new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
        new Date(ms),
      )
    : "–";

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** How many places there are, by what is said of them and by category. */
function PlaceNumbers({ stats: { places, cats } }: { stats: Stats }) {
  const t = useT();
  const card = (n: number, label: string) => (
    <div>
      <b>{n ?? 0}</b>
      <span>{label}</span>
    </div>
  );
  return (
    <>
      <h4>{t("Places")}</h4>
      <div className="cards">
        {card(places.total, t("places"))}
        {card(places.done, t("✓ done"))}
        {card(places.must, t("★ wishlist"))}
        {card(places.to_book, t("to book"))}
        {card(places.booked, t("booked"))}
        {places.assistant > 0 && card(places.assistant, t("✨ Assistant’s picks"))}
      </div>
      <table>
        <thead>
          <tr>
            <th>{t("Category")}</th>
            <th className="n">{t("places")}</th>
            <th className="n">{t("✓ done")}</th>
          </tr>
        </thead>
        <tbody>
          {cats.map(({ cat, n, done }) => (
            <tr key={cat}>
              <td>{catName(cat)}</td>
              <td className="n">{n}</td>
              <td className="n">{done || 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Who is on the trip: their devices, when they were last here, and how much they changed. */
function PeopleNumbers({ stats }: { stats: Stats }) {
  const t = useT();
  const editsOf = new Map(stats.edits.map((edits) => [edits.who_id, edits]));
  return (
    <>
      <h4>{t("People")}</h4>
      <table>
        <thead>
          <tr>
            <th>{t("Name")}</th>
            <th className="n">{t("Devices")}</th>
            <th>{t("Last active")}</th>
            <th className="n">{t("Changes")}</th>
          </tr>
        </thead>
        <tbody>
          {stats.people.map((person) => {
            const edits = editsOf.get(person.id);
            const isAssistant = person.role === "assistant"; // it has no devices, so its last change counts
            return (
              <tr key={person.id}>
                <td>{person.name}</td>
                <td className="n">{isAssistant ? "–" : `${person.devices}/${person.max_devices}`}</td>
                <td>{fmtDate(isAssistant ? (edits?.last ?? null) : person.last_active)}</td>
                <td className="n">
                  {edits ? edits.changes : 0}
                  {edits?.added ? ` (+${edits.added})` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** The changes of the last two weeks, a bar for each day. */
function DayNumbers({ stats: { days } }: { stats: Stats }) {
  const t = useT();
  const most = Math.max(1, ...days.map((day) => day.changes));
  return (
    <>
      <h4>{t("Last 14 days")}</h4>
      <div className="bars" aria-hidden="true">
        {days.map(({ day, changes, blocked }) => (
          <i
            key={day}
            className={blocked ? "blk" : ""}
            style={{ height: `${(changes / most) * 100}%` }}
            title={`${day}: ${changes}`}
          />
        ))}
      </div>
      <p className="small">
        {t("{c} changes · {s} sign-ins · {b} refused devices", {
          c: String(sum(days.map((day) => day.changes))),
          s: String(sum(days.map((day) => day.signins || 0))),
          b: String(sum(days.map((day) => day.blocked || 0))),
        })}
      </p>
    </>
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
  /** Remove what is only kept to be brought back. */
  const makeRoom = () =>
    run(async () => {
      const { freed } = await sure(tripKeys(HERE.id), people.freeSpace);
      useApp.getState().toast(t("{n} MB are free again", { n: mb(freed) }));
      setAsking(false);
      await load();
    });
  if (failed)
    return (
      <div className="status">
        {navigator.onLine ? t("That didn’t work. Try again.") : t("This needs a connection.")}
      </div>
    );
  if (!stats) return <div className="status">{t("Loading…")}</div>;
  return (
    <div className="stats">
      <PlaceNumbers stats={stats} />
      <PeopleNumbers stats={stats} />
      <DayNumbers stats={stats} />
      <h4>{t("Storage")}</h4>
      <p className="small">
        {t("This trip uses {used} MB of the {max} MB it may.", { used: mb(stats.bytes), max: mb(stats.limit) })}{" "}
        {tn(stats.photos, "{n} photo", "{n} photos")}
      </p>
      <div className="meter">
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
