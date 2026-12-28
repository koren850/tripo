// Who can manage the site: the admin's passkeys, and the devices where they are signed in as the admin.
import { useCallback, useEffect, useState } from "react";
import { useT } from "../../../i18n";
import { deviceName } from "../../activity/words";
import { useOnline } from "../../bits";
import { hostKeys, type Host } from "../../people";
import { call, why } from "../../people/api";
import { Passkeys } from "../../people/Passkeys";
import { useFocusAfterRow } from "../../people/focus";
import { Wrong, ago, useWork } from "../../people/ui";
import { adminApi, type HostDevice } from "./api";
import { Failed } from "./parts";

/** removed: how many passkeys were removed here; each ends the sign-in of the other devices. */
function Devices({ removed }: { removed: number }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [devices, setDevices] = useState<HostDevice[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(
    () =>
      adminApi.devices().then(
        (list) => {
          setDevices(list);
          setFailed(null);
        },
        (e) => setFailed(why(e)),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load, removed]);
  useOnline(load);
  const noteFocus = useFocusAfterRow(devices, "devicesTitle");
  const signOut = async (work: () => Promise<unknown>, done: string) => {
    await run(work, done);
    await load();
  };
  return (
    <section className="pblock" id="hostDevices" onFocus={noteFocus}>
      <h3 id="devicesTitle" tabIndex={-1}>
        {t("Where you’re signed in as the admin")}
      </h3>
      <p className="small">
        {t(
          "Signing a device out also closes the trips you opened as the admin, on every device. You can open them again.",
        )}
      </p>
      {failed && <Failed text={failed} onAgain={load} />}
      <ul className="devs">
        {devices?.map(({ id, device, created_at, last_seen, here }) => {
          const label = deviceName(device);
          return (
            <li key={id}>
              <span className="dname">
                <bdi>{label}</bdi>
                <br />
                <span className="small">
                  {t("signed in {when} · active {active}", { when: ago(created_at), active: ago(last_seen) })}
                </span>
              </span>
              {here ? (
                <span className="small">{t("this device")}</span>
              ) : (
                <button
                  type="button"
                  className="btn small-btn"
                  disabled={busy}
                  aria-label={t("Sign out {device}", { device: label })}
                  onClick={() => signOut(() => adminApi.signOut(id), t("{device} is signed out", { device: label }))}
                >
                  {t("Sign out")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {devices && devices.length > 2 && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => signOut(adminApi.signOutOthers, t("All other devices are signed out"))}
        >
          {t("Sign out all others")}
        </button>
      )}
      <Wrong text={problem} />
    </section>
  );
}

export function AccessPart({ host }: { host: Host }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [removed, setRemoved] = useState(0);
  return (
    <section className="adminpart">
      <h2>{t("Your access")}</h2>
      <div className="people adminparts">
        <Passkeys keys={hostKeys} host onRemoved={() => setRemoved((n) => n + 1)} />
        <Devices removed={removed} />
      </div>
      <p className="small">
        {t(
          "If something here wasn’t you, change the setup secret, then use it to make a new passkey: that ends everyone else’s access as the admin.",
        )}
      </p>
      <Wrong text={problem} />
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={async () => {
          if (await run(() => call("DELETE", "/api/host"))) location.hash = "trips";
          await host.reload();
        }}
      >
        {t("Sign out as admin")}
      </button>
    </section>
  );
}
