// Settings → Devices: who is signed in where, and when an unused device is signed out.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../../data/store";
import { people, type Person } from "../../data/sync";
import { personColor } from "../../lib/places";
import { t as tt, tn, useT } from "../../i18n";
import { ago } from "../people";
import { Trouble, useFields, useSave } from "./save";

/** Every signed-in device, online ones first, with a sign-out button. */
export function Devices() {
  const t = useT();
  const online = useApp((s) => s.onlineDevices);
  const mine = useApp((s) => s.mySession);
  const tick = useApp((s) => s.peopleTick);
  const [list, setList] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      people
        .list()
        .then((l) => {
          setList(l);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    load();
  }, [load, tick]);
  if (failed)
    return (
      <div className="status">{navigator.onLine ? tt("Couldn’t load people.") : tt("People needs a connection.")}</div>
    );
  if (!list) return <div className="status">{t("Loading…")}</div>;
  const devices = list
    .filter((person) => !person.revoked_at && person.role !== "assistant")
    .flatMap((person) =>
      (person.devices || []).map((device) => ({ person, device, isOnline: online.includes(device.id) })),
    )
    .sort((a, b) => +b.isOnline - +a.isOnline || (b.device.last_seen || 0) - (a.device.last_seen || 0));
  const onlineNow = devices.filter((d) => d.isOnline).length;
  const signOut = async (person: Person, id: string, name: string) => {
    try {
      await people.signOutDevice(person.id, id);
      useApp.getState().toast(t("Signed out {device}", { device: name }));
      load();
    } catch {
      useApp.getState().toast(t("That didn’t work. Try again."));
    }
  };
  return (
    <>
      <p className="small">
        {onlineNow
          ? tn(onlineNow, "{n} device online now", "{n} devices online now")
          : t("Nobody is online right now.")}{" "}
        {t("A signed-out device needs a new invitation, or a code from another device of that person.")}
      </p>
      {!devices.length && <div className="empty">{t("No devices signed in.")}</div>}
      <ul className="devs">
        {devices.map(({ person, device, isOnline }) => (
          <li key={device.id}>
            <span className={`dot${isOnline ? " on" : ""}`} aria-label={isOnline ? t("online") : t("offline")} />
            <span className="dname">
              <span className="achip" style={{ background: personColor(person.id) || undefined }}>
                {person.name}
              </span>{" "}
              {device.device || t("Device")}
              {device.place ? ` · ${device.place}` : ""}
              <br />
              <span className="small">
                {t("signed in {when} · active {active}", {
                  when: ago(device.created_at),
                  active: isOnline ? t("now") : ago(device.last_seen),
                })}
              </span>
            </span>
            {device.id !== mine ? (
              <button
                className="btn small-btn"
                onClick={() => signOut(person, device.id, device.device || t("Device"))}
              >
                {t("Sign out")}
              </button>
            ) : (
              <span className="small">{t("this device")}</span>
            )}
          </li>
        ))}
      </ul>
      <IdleDays />
    </>
  );
}

/** After how many days an unused device is signed out. */
function IdleDays() {
  const t = useT();
  const s = useSave();
  const read = (d: Record<string, unknown>) => (Number.isInteger(d.idleDays) ? Number(d.idleDays) : 0);
  const { f: days, setF: setDays, sent, answered } = useFields(() => read(s.data));
  const options = [...new Set([0, 30, 90, 180, 365, days])].sort((a, b) => a - b);
  return (
    <form
      className="form gapped"
      id="idleForm"
      onSubmit={async (e) => {
        e.preventDefault();
        sent();
        const d = await s.save({ idleDays: days || null });
        if (d) answered(read(d));
      }}
    >
      <label>
        {t("Sign out devices nobody uses")}
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {options.map((d) => (
            <option key={d} value={d}>
              {d ? tn(d, "After {n} day", "After {n} days") : t("Never")}
            </option>
          ))}
        </select>
      </label>
      <Trouble s={s} onData={(d) => answered(read(d))} />
      <button className="btn" disabled={s.busy || days === read(s.data)}>
        {t("Save")}
      </button>
    </form>
  );
}
