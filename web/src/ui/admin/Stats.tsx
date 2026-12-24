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

const fmtDate = (ms: number | null) =>
  ms
    ? new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
        new Date(ms),
      )
    : "–";

const mb = (b: number) => (b / 1048576).toFixed(1);

/** Numbers about the trip: places, who is active and how much they changed, changes per day, storage. */
export function StatsBody() {
  const t = useT();
  const tick = useApp((s) => s.peopleTick);
  const lastSync = useApp((s) => s.lastSync);
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState(false);
  const [room, setRoom] = useState(false);
  const { busy, problem, run } = useWork();
  const load = useCallback(
    () =>
      people
        .stats()
        .then((x) => {
          setS(x);
          setErr(false);
        })
        .catch(() => setErr(true)),
    [],
  );
  useEffect(() => {
    load();
  }, [load, tick, lastSync]);
  const free = () =>
    run(async () => {
      const { freed } = await sure(tripKeys(HERE.id), people.freeSpace);
      useApp.getState().toast(t("{n} MB are free again", { n: mb(freed) }));
      setRoom(false);
      await load();
    });
  if (err)
    return (
      <div className="status">
        {navigator.onLine ? t("That didn’t work. Try again.") : t("This needs a connection.")}
      </div>
    );
  if (!s) return <div className="status">{t("Loading…")}</div>;
  const p = s.places;
  const max = Math.max(1, ...s.days.map((d) => d.changes));
  const edits = new Map(s.edits.map((e) => [e.who_id, e]));
  const card = (n: number, l: string) => (
    <div>
      <b>{n ?? 0}</b>
      <span>{l}</span>
    </div>
  );
  return (
    <div className="stats">
      <h4>{t("Places")}</h4>
      <div className="cards">
        {card(p.total, t("places"))}
        {card(p.done, t("✓ done"))}
        {card(p.must, t("★ wishlist"))}
        {card(p.to_book, t("to book"))}
        {card(p.booked, t("booked"))}
        {p.assistant > 0 && card(p.assistant, t("✨ Assistant’s picks"))}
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
          {s.cats.map((c) => (
            <tr key={c.cat}>
              <td>{catName(c.cat)}</td>
              <td className="n">{c.n}</td>
              <td className="n">{c.done || 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
          {s.people.map((x) => {
            const e = edits.get(x.id);
            const bot = x.role === "assistant";
            return (
              <tr key={x.id}>
                <td>{x.name}</td>
                <td className="n">{bot ? "–" : `${x.devices}/${x.max_devices}`}</td>
                <td>{bot ? fmtDate(e?.last ?? null) : fmtDate(x.last_active)}</td>
                <td className="n">
                  {e ? e.changes : 0}
                  {e?.added ? ` (+${e.added})` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h4>{t("Last 14 days")}</h4>
      <div className="bars" aria-hidden="true">
        {s.days.map((d) => (
          <i
            key={d.day}
            className={d.blocked ? "blk" : ""}
            style={{ height: `${(d.changes / max) * 100}%` }}
            title={`${d.day}: ${d.changes}`}
          />
        ))}
      </div>
      <p className="small">
        {t("{c} changes · {s} sign-ins · {b} refused devices", {
          c: String(s.days.reduce((a, d) => a + d.changes, 0)),
          s: String(s.days.reduce((a, d) => a + (d.signins || 0), 0)),
          b: String(s.days.reduce((a, d) => a + (d.blocked || 0), 0)),
        })}
      </p>
      <h4>{t("Storage")}</h4>
      <p className="small">
        {t("This trip uses {used} MB of the {max} MB it may.", { used: mb(s.bytes), max: mb(s.limit) })}{" "}
        {tn(s.photos, "{n} photo", "{n} photos")}
      </p>
      <div className="meter">
        <i style={{ width: `${Math.min(100, (s.bytes / s.limit) * 100)}%` }} />
      </div>
      {s.bytes > 0.8 * s.limit && (
        <p className="small warn" id="nearlyFull">
          {t(
            "The trip is nearly full. When it is, the oldest versions in the history make room by themselves, and then nothing new can be added.",
          )}
        </p>
      )}
      {room ? (
        <div className="rollbox">
          <p>
            {t(
              "Deleted places, older versions of every place and of the trip info, and the photos only they show are removed for good: they can’t be brought back. What is on the map now stays, and so does the list of who changed what.",
            )}
          </p>
          <Wrong text={problem} />
          <div className="row">
            <button type="button" className="btn danger" id="roomYes" disabled={busy} onClick={free}>
              {t("Remove them for good")}
            </button>
            <button type="button" className="btn" onClick={() => setRoom(false)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn" id="room" onClick={() => setRoom(true)}>
          {t("Make room…")}
        </button>
      )}
      <p className="small">
        {t("Daily requests (free plan: 100,000 a day) are shown in the Cloudflare dashboard, not here.")}
      </p>
    </div>
  );
}
