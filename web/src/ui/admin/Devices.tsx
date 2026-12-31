// Settings → Devices: who is signed in where, and when an unused device is signed out.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../../data/store";
import { people, type Person } from "../../data/sync";
import { personColor } from "../../lib/places";
import { t as tt, tn, useT } from "../../i18n";
import { deviceName } from "../activity/words";
import { useOnline } from "../bits";
import { ago } from "../people";
import { ConfirmBox, withNames } from "../people/ui";
import { Trouble, useAskBeforeLeaving, useFields, useSave } from "./save";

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
  useOnline(load);
  const [asking, ask] = useState<string | null>(null); // the device it is asked about
  const [leaving, setLeaving] = useState<string | null>(null); // the device that is being signed out
  if (failed)
    return (
      <div className="status">
        {navigator.onLine ? tt("Couldn’t load people.") : tt("People needs a connection.")}{" "}
        <button type="button" className="linkish" onClick={load}>
          {t("Try again")}
        </button>
      </div>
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
    setLeaving(id);
    try {
      await people.signOutDevice(person.id, id);
      useApp.getState().toast(t("Signed out {device}", { device: name }));
      await load();
    } catch {
      useApp.getState().toast(t("That didn’t work. Try again."));
    }
    setLeaving(null);
  };
  return (
    <>
      <p className="nowonline">
        {onlineNow
          ? tn(onlineNow, "{n} device online now", "{n} devices online now")
          : t("Nobody is online right now.")}
      </p>
      <p className="small">
        {t("A signed-out device needs a new invitation, or a code from another device of that person.")}
      </p>
      {!devices.length && <div className="empty">{t("No devices signed in.")}</div>}
      <ul className="devs">
        {devices.map(({ person, device, isOnline }) => (
          <li key={device.id}>
            <span className="dname">
              <span className="achip" style={{ background: personColor(person.id) || undefined }}>
                <bdi>{person.name}</bdi>
              </span>{" "}
              <bdi>{deviceName(device.device)}</bdi>
              {device.place && (
                <>
                  {" · "}
                  <bdi>{device.place}</bdi>
                </>
              )}
              <span className="small state">
                <span className={`dot${isOnline ? " on" : ""}`} aria-hidden="true" />
                {isOnline ? t("Online now") : t("Offline, last active {when}", { when: ago(device.last_seen) })}
              </span>
              <span className="small state">{t("Signed in {when}", { when: ago(device.created_at) })}</span>
            </span>
            {device.id !== mine ? (
              <button
                type="button"
                className="btn small-btn"
                aria-label={t("Sign out {person}, {device}", {
                  person: person.name,
                  device: deviceName(device.device),
                })}
                disabled={leaving === device.id}
                id={`out-${device.id}`}
                onClick={() => ask(device.id)}
              >
                {t("Sign out")}
              </button>
            ) : (
              <span className="small">{t("this device")}</span>
            )}
            {asking === device.id && (
              <ConfirmBox
                danger
                yes={t("Sign out")}
                busy={leaving === device.id}
                from={`out-${device.id}`}
                onYes={() => {
                  ask(null);
                  signOut(person, device.id, deviceName(device.device));
                }}
                onNo={() => ask(null)}
              >
                {withNames(t("Sign {name} out on {device}? They need a new invitation or a code to come back there."), {
                  name: person.name,
                  device: deviceName(device.device),
                })}
              </ConfirmBox>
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
  const saving = useSave();
  const read = (d: Record<string, unknown>) => (Number.isInteger(d.idleDays) ? Number(d.idleDays) : 0);
  const { form: days, setForm: setDays, sent, answered } = useFields(() => read(saving.data));
  const dirty = days !== read(saving.data);
  useAskBeforeLeaving(dirty);
  const options = [...new Set([0, 30, 90, 180, 365, days])].sort((a, b) => a - b);
  return (
    <form
      className="form gapped"
      id="idleForm"
      onSubmit={async (e) => {
        e.preventDefault();
        sent();
        const saved = await saving.save({ idleDays: days || null });
        if (saved) answered(read(saved));
      }}
    >
      <label>
        {t("Sign out devices nobody uses")}
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {options.map((n) => (
            <option key={n} value={n}>
              {n ? tn(n, "After {n} day", "After {n} days") : t("Never")}
            </option>
          ))}
        </select>
      </label>
      <Trouble saving={saving} onData={(data) => answered(read(data))} />
      <button className="btn" disabled={saving.busy || !dirty}>
        {t("Save")}
      </button>
    </form>
  );
}
