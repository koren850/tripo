// "Meet here": share a pin for everyone (where you are now, or a point you choose on the map) with a short note; it
// disappears by itself after a few hours. Also shows an open pin: who, note, when, directions, remove.
import { useEffect, useRef, useState } from "react";
import { listAgain, useApp, type Meet } from "../data/store";
import { liveMeets, sharedText } from "../lib/meets";
import { nameOf, useMyId, useRoster } from "../lib/roster";
import { meet } from "../data/sync";
import { personColor, type Place } from "../lib/places";
import { ROUGH_M } from "../lib/locate";
import { TRIP } from "../lib/trip";
import { useAsks, useUnsaved } from "../lib/unsaved";
import { textDir, useT } from "../i18n";
import { DropPin, useMeetOnMap, type At } from "./add/DropPin";
import { useIsOnline } from "./bits";
import { Icon } from "./icons";
import { MeetRow } from "./MeetRow";
import { fromText, useFrom } from "./list/from";
import { BackBtn } from "./detail/BackBtn";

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
      <h2>{sel ? t("Meet here") : t("Share where to meet")}</h2>
    </>
  );
}

/** Call it before asking the server. What it gives back goes to the list, unless the person is somewhere else by then. */
type LeaveLater = () => () => void;

/** A meeting point that someone shared. onRemoving: whether it is being taken away from here. */
function OpenMeet(props: { m: Meet; onRemoving: (yes: boolean) => void; leaveLater: LeaveLater }) {
  const { m, onRemoving, leaveLater } = props;
  const t = useT();
  const mine = useMyId() === m.id;
  const owner = useApp((s) => s.role === "owner");
  const visit = useRef(true);
  useEffect(() => {
    visit.current = true;
    return () => {
      visit.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    const { toast } = useApp.getState();
    const leave = leaveLater();
    onRemoving(true);
    setBusy(true);
    try {
      await meet.remove(m.id);
      toast(t("Removed"));
      leave();
    } catch {
      toast(t("That didn’t work. Try again."));
      if (visit.current) onRemoving(false);
      setBusy(false);
    }
  };
  return (
    <div className="meet-open">
      <p>
        <bdi className="achip" style={{ background: personColor(m.id) }}>
          {nameOf(m.id)}
        </bdi>{" "}
        <span className="small">{sharedText(m)}</span>
      </p>
      {m.note && (
        <p className="meetnote">
          “<bdi>{m.note}</bdi>”
        </p>
      )}
      <div className="row">
        <a className="btn primary" href={directionsUrl(m)} target="_blank" rel="noopener noreferrer">
          {t("Directions")}
        </a>
        <button
          className="btn"
          onClick={() => dispatchEvent(new CustomEvent("map:fly", { detail: { lat: m.lat, lng: m.lng } }))}
        >
          {t("Show on map")}
        </button>
        {(mine || owner) && (
          <button className="btn danger" disabled={busy} onClick={remove}>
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
      <h3>{t("Shared now")}</h3>
      {meets.map((m) => (
        <MeetRow key={m.id} m={m} />
      ))}
    </>
  );
}

/** Where the point of a new meeting pin comes from: the phone's position, or the map. */
function usePoint() {
  const t = useT();
  const [point, setPoint] = useState<At | null>(null);
  const [how, setHow] = useState<"" | "gps" | "map">("");
  const [picking, setPicking] = useState(false);
  // The last way chosen to say where: a position that comes after another choice is not wanted any more.
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  /** The point is where this phone is. */
  const fromPosition = () => {
    const { toast } = useApp.getState();
    if (!("geolocation" in navigator)) {
      toast(t("This phone can’t share its location."));
      return;
    }
    const mine = ++turn.current;
    setHow("gps");
    setPoint(null);
    setPicking(false); // one way at a time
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
  /** The point is chosen on the map: the drawer goes down for it (add/DropPin.tsx). */
  const fromMap = () => {
    turn.current++;
    setPicking(true);
  };
  /** Chosen, or not after all: then the point stays the one it was. */
  const picked = (at?: At) => {
    setPicking(false);
    if (at) {
      setPoint(at);
      setHow("map");
    } else if (!point) setHow("");
    useApp.setState({ snap: 2 });
  };
  return { point, how, picking, fromPosition, fromMap, picked };
}

/** The form to share your own. */
function ShareMeet({ leaveLater }: { leaveLater: LeaveLater }) {
  const t = useT();
  const { point, how, picking, fromPosition, fromMap, picked } = usePoint();
  const [note, setNote] = useState("");
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);
  const online = useIsOnline();
  const lost = useApp((s) => s.lost);
  const from = useFrom();
  useUnsaved(!!point || !!note.trim());
  useAsks(!!note.trim());
  useMeetOnMap(point, useMyId());
  const distance = point && fromText(t, { name: "", cat: "", ...point } as Place, from);

  const share = async () => {
    if (!point) return;
    const { toast } = useApp.getState();
    const leave = leaveLater();
    setBusy(true);
    try {
      await meet.share(point.lat, point.lng, note, hours);
      toast(t("Shared with everyone"));
      leave();
    } catch (e) {
      // (an error without a status: no answer came)
      const offline = lost || !navigator.onLine || (e as { status?: number }).status === undefined;
      toast(offline ? t("Sharing needs a connection.") : t("That didn’t work. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {(lost || !online) && (
        <p className="note" id="meetOffline" role="status">
          {t("Sharing needs a connection.")}
        </p>
      )}
      <p className="small">
        {t("Drop a pin for everyone: where you are, or any point on the map. It disappears by itself.")}
      </p>
      <div className="row">
        <button className={`btn${how === "gps" ? " primary" : ""}`} id="meetGps" onClick={fromPosition}>
          <Icon n="pin" size={18} /> {t("Where I am now")}
        </button>
        <button className={`btn${how === "map" ? " primary" : ""}`} id="meetPick" onClick={fromMap}>
          <Icon n="map" size={18} /> {t("Pick on the map")}
        </button>
      </div>
      <p className="meetpoint" role="status">
        {how === "gps" && !point && t("Finding you…")}
        {point && (
          <>
            <Icon n="check" size={18} sw={2.6} />
            <span>
              {t("Point set")}
              {distance && ` · ${distance}`}
            </span>
          </>
        )}
      </p>
      <label>
        {t("Note (optional)")}
        <input
          id="meetNote"
          dir={textDir(note)}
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
      {picking && <DropPin at={point} onDone={picked} onCancel={() => picked()} />}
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
  const viewer = useApp((s) => s.role === "viewer");
  const open = sel ? meets.find((m) => m.id === sel) : null;
  const [removing, setRemoving] = useState(false);
  // This pin or form, as long as it is the one that is open: an answer that comes later leaves the next one alone.
  const visit = useRef(0);
  useEffect(
    () => () => {
      visit.current++;
      setRemoving(false);
    },
    [sel],
  );
  /** Gives back how to go to the list, unless the person has gone somewhere else since. */
  const leaveLater = () => {
    const now = visit.current;
    return () => {
      if (now === visit.current) useApp.setState((s) => ({ ...listAgain(s), meetSel: null }));
    };
  };
  const gone = !!sel && !open;
  useEffect(() => {
    // taken away, or over: the heading would go on naming it, and the person's next point would take the place of the form
    if (gone && !removing) {
      useApp.setState({ meetSel: null });
      useApp.getState().toast(t("That place isn’t on this map any more."));
    }
  }, [gone, removing]);

  if (open) return <OpenMeet key={open.id} m={open} onRemoving={setRemoving} leaveLater={leaveLater} />;
  const shared = meets.length > 0 && <SharedNow meets={meets} />;
  return (
    <div className="form meet">
      {!viewer && !gone && <ShareMeet leaveLater={leaveLater} />}
      {viewer && !shared && <p className="small">{t("Nobody is sharing a place to meet now.")}</p>}
      {shared}
    </div>
  );
}
