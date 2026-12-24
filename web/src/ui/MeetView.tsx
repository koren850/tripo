// "Meet here": share a pin for everyone (where you are now, or a point you tap on the map) with a short note; it
// disappears by itself after a few hours. Also shows an open pin: who, note, when, directions, remove.
import { useEffect, useRef, useState } from "react";
import { useApp, type Meet } from "../data/store";
import { hhmm, liveMeets } from "../lib/meets";
import { nameOf, useMyId, useRoster } from "../lib/roster";
import { meet } from "../data/sync";
import { personColor } from "../lib/places";
import { ROUGH_M } from "../lib/locate";
import { TRIP } from "../lib/trip";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { useBackStep } from "../lib/nav";
import { BackBtn } from "./views";
import { useT } from "../i18n";

/** Re-render every minute (pins expire, "5 min ago" moves on). */
function useMinute() {
  const [, set] = useState(0);
  useEffect(() => {
    const i = setInterval(() => set((n) => n + 1), 60_000);
    return () => clearInterval(i);
  }, []);
}
const directionsUrl = (m: Meet) =>
  `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}&travelmode=${TRIP.travel === "drive" ? "driving" : "walking"}`;

/** The heading of a meeting point. */
export function MeetHead() {
  const t = useT();
  const sel = useApp((s) => s.meetSel);
  return (
    <>
      <BackBtn label={t("Places")} />
      <h2 style={{ textAlign: "end" }}>{sel ? t("Meet here") : t("Share where to meet")}</h2>
    </>
  );
}

/** A meeting point that someone shared. onRemove: only for who may take it away. */
function OpenMeet({ m, onRemove }: { m: Meet; onRemove?: () => void }) {
  const t = useT();
  return (
    <div className="meet-open">
      <p>
        <span className="achip" style={{ background: personColor(m.id) }}>
          {nameOf(m.id)}
        </span>{" "}
        {t("shared where to meet at {time}", { time: hhmm(m.at) })}
      </p>
      {m.note && <p className="meetnote">“{m.note}”</p>}
      <p className="small">{t("Until {time}", { time: hhmm(m.until) })}</p>
      <div className="row">
        <a className="btn primary" href={directionsUrl(m)} target="_blank" rel="noopener noreferrer">
          {t("Directions")}
        </a>
        <button
          className="btn"
          onClick={() => dispatchEvent(new CustomEvent("pt:fly", { detail: { lat: m.lat, lng: m.lng } }))}
        >
          {t("Show on map")}
        </button>
        {onRemove && (
          <button className="btn danger" onClick={onRemove}>
            {t("Remove")}
          </button>
        )}
      </div>
    </div>
  );
}

/** What is shared now, under the form. */
function SharedNow({ meets }: { meets: Meet[] }) {
  const t = useT();
  return (
    <>
      <h4>{t("Shared now")}</h4>
      {meets.map((m) => (
        <button key={m.id} className="meetrow" onClick={() => useApp.getState().openMeet(m.id)}>
          📍 <b>{nameOf(m.id)}</b> · {hhmm(m.at)}
          {m.note ? ` · ${m.note}` : ""}
        </button>
      ))}
    </>
  );
}

/** A meeting point that someone shared, or the form to share your own. */
export default function MeetBody() {
  const t = useT();
  useMinute();
  useRoster();
  const meets = liveMeets(useApp((s) => s.meets));
  const sel = useApp((s) => s.meetSel);
  const me = useMyId();
  const role = useApp((s) => s.role);
  const toast = useApp.getState().toast;
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [how, setHow] = useState<"" | "gps" | "map">("");
  const [note, setNote] = useState("");
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);
  const open = sel ? meets.find((m) => m.id === sel) : null;

  useUnsaved(!open && (!!point || !!note.trim()));
  useAsks(!open && !!note.trim());
  const turn = useRef(0); // the last way chosen to say where: a position that comes after another choice is not wanted any more
  const visit = useRef(0); // this pin or form, as long as it is the one that is open: an answer that comes later leaves the next one alone
  const [removing, setRemoving] = useState(false);
  const gone = !!sel && !open;
  useEffect(() => {
    // taken away, or over: the heading would go on naming it, and the person's next point would take the place of the form
    if (gone && !removing) {
      useApp.setState({ meetSel: null });
      toast(t("That place isn’t on this map any more."));
    }
  }, [gone, removing]);
  // Back ends the choosing on the map first; and it doesn't go on when another screen has taken this one's place.
  const picking = useApp((s) => !!s.picking);
  useBackStep(picking, () => useApp.setState({ picking: null, snap: 2 }));
  useEffect(
    () => () => {
      turn.current++;
      visit.current++;
      setHow("");
      setRemoving(false);
      useApp.setState({ picking: null });
    },
    [sel],
  );
  /** Done, and back to the list, unless the person has gone somewhere else since that visit. */
  const leave = (then: number) => {
    if (then === visit.current) useApp.setState({ view: "list", meetSel: null });
  };

  if (open) {
    const remove = async () => {
      const now = visit.current;
      setRemoving(true);
      try {
        await meet.remove(open.id);
        toast(t("Removed"));
        leave(now);
      } catch {
        toast(t("That didn’t work. Try again."));
        if (now === visit.current) setRemoving(false);
      }
    };
    return <OpenMeet m={open} onRemove={open.id === me || role === "owner" ? remove : undefined} />;
  }

  /** The point is where this phone is. */
  const fromPosition = () => {
    if (!("geolocation" in navigator)) {
      toast(t("This phone can’t share its location."));
      return;
    }
    const mine = ++turn.current;
    setHow("gps");
    setPoint(null);
    useApp.setState({ picking: null }); // one way at a time
    const failed = () => {
      if (mine === turn.current) {
        setHow("");
        toast(t("Couldn’t get your location. Pick the point on the map instead."));
      }
    };
    // (a rough position would send everyone to a wrong place)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (p.coords.accuracy > ROUGH_M) failed();
        else if (mine === turn.current) setPoint({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      failed,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  };
  /** The point is where they tap: the drawer goes down for it. */
  const fromMap = () => {
    turn.current++;
    setHow("map");
    useApp.setState({
      snap: 0,
      picking: (p) => {
        setPoint({ lat: p.lat, lng: p.lng });
        useApp.setState({ picking: null, snap: 2 });
      },
    });
  };
  const share = async () => {
    if (!point) return;
    const now = visit.current;
    setBusy(true);
    try {
      await meet.share(point.lat, point.lng, note, hours);
      toast(t("Shared with everyone"));
      leave(now);
    } catch {
      toast(navigator.onLine ? t("That didn’t work. Try again.") : t("Sharing needs a connection."));
    } finally {
      setBusy(false);
    }
  };
  const shared = meets.length > 0 && <SharedNow meets={meets} />;
  if (role === "viewer")
    return (
      <div className="form meet">
        {shared || <p className="small">{t("Nobody is sharing a place to meet now.")}</p>}
      </div>
    );
  return (
    <div className="form meet">
      <p className="small">
        {t("Drop a pin for everyone: where you are, or any point on the map. It disappears by itself.")}
      </p>
      <div className="row">
        <button className={`btn${how === "gps" ? " primary" : ""}`} id="meetGps" onClick={fromPosition}>
          📍 {t("Where I am now")}
        </button>
        <button className={`btn${how === "map" ? " primary" : ""}`} id="meetPick" onClick={fromMap}>
          🗺️ {t("Pick on the map")}
        </button>
      </div>
      {how === "gps" && !point && <p className="small">{t("Finding you…")}</p>}
      {point && <p className="small">✓ {t("Point set")}</p>}
      <label>
        {t("Note (optional)")}
        <input
          id="meetNote"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={80}
          placeholder={t("e.g. by the main entrance")}
        />
      </label>
      <label>
        {t("Show it for")}
        <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          {[1, 2, 3, 6, 12].map((h) => (
            <option key={h} value={h}>
              {t("{n} h", { n: String(h) })}
            </option>
          ))}
        </select>
      </label>
      <button className="btn primary" id="meetShare" disabled={!point || busy} onClick={share}>
        {t("Share with everyone")}
      </button>
      {shared}
    </div>
  );
}
