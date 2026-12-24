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
  const [err, setErr] = useState(false);
  const load = useCallback(
    () =>
      people
        .list()
        .then((l) => {
          setList(l);
          setErr(false);
        })
        .catch(() => setErr(true)),
    [],
  );
  useEffect(() => {
    load();
  }, [load, tick]);
  if (err)
    return (
      <div className="status">{navigator.onLine ? tt("Couldn’t load people.") : tt("People needs a connection.")}</div>
    );
  if (!list) return <div className="status">{t("Loading…")}</div>;
  const devs = list
    .filter((p) => !p.revoked_at && p.role !== "assistant")
    .flatMap((p) => (p.devices || []).map((d) => ({ p, d, on: online.includes(d.id) })))
    .sort((a, b) => +b.on - +a.on || (b.d.last_seen || 0) - (a.d.last_seen || 0));
  const n = devs.filter((x) => x.on).length;
  const out = async (p: Person, id: string, name: string) => {
    try {
      await people.signOutDevice(p.id, id);
      useApp.getState().toast(t("Signed out {device}", { device: name }));
      load();
    } catch {
      useApp.getState().toast(t("That didn’t work. Try again."));
    }
  };
  return (
    <>
      <p className="small">
        {n ? tn(n, "{n} device online now", "{n} devices online now") : t("Nobody is online right now.")}{" "}
        {t("A signed-out device needs a new invitation, or a code from another device of that person.")}
      </p>
      {!devs.length && <div className="empty">{t("No devices signed in.")}</div>}
      <ul className="devs">
        {devs.map(({ p, d, on }) => (
          <li key={d.id}>
            <span className={`dot${on ? " on" : ""}`} aria-label={on ? t("online") : t("offline")} />
            <span className="dname">
              <span className="achip" style={{ background: personColor(p.id) || undefined }}>
                {p.name}
              </span>{" "}
              {d.device || t("Device")}
              {d.place ? ` · ${d.place}` : ""}
              <br />
              <span className="small">
                {t("signed in {when} · active {active}", {
                  when: ago(d.created_at),
                  active: on ? t("now") : ago(d.last_seen),
                })}
              </span>
            </span>
            {d.id !== mine ? (
              <button className="btn small-btn" onClick={() => out(p, d.id, d.device || t("Device"))}>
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

function IdleDays() {
  const t = useT();
  const s = useSave();
  const read = (d: Record<string, unknown>) => (Number.isInteger(d.idleDays) ? Number(d.idleDays) : 0);
  const { f: n, setF: setN, sent, answered } = useFields(() => read(s.data));
  const options = [...new Set([0, 30, 90, 180, 365, n])].sort((a, b) => a - b);
  return (
    <form
      className="form gapped"
      id="idleForm"
      onSubmit={async (e) => {
        e.preventDefault();
        sent();
        const d = await s.save({ idleDays: n || null });
        if (d) answered(read(d));
      }}
    >
      <label>
        {t("Sign out devices nobody uses")}
        <select value={n} onChange={(e) => setN(Number(e.target.value))}>
          {options.map((d) => (
            <option key={d} value={d}>
              {d ? tn(d, "After {n} day", "After {n} days") : t("Never")}
            </option>
          ))}
        </select>
      </label>
      <Trouble s={s} onData={(d) => answered(read(d))} />
      <button className="btn" disabled={s.busy || n === read(s.data)}>
        {t("Save")}
      </button>
    </form>
  );
}
