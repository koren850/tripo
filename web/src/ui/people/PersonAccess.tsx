// How one person gets in, as an owner sees it: the devices they are signed in on, and their invitation. Parts of PersonRow.
import { useState } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.ts";
import { deviceName } from "../activity/words";
import type { Person } from "./api";
import { ConfirmBox, DAYS, Pick, ROLE, ago, days, until, withNames } from "./ui";

/** The devices a person is signed in on. session: the one this app runs on. signOut: of one device, or without it of all
 *  others. */
export function Devices({
  p,
  mine,
  session,
  busy,
  signOut,
}: {
  p: Person;
  mine: boolean;
  session: string | null;
  busy: boolean;
  signOut: (device?: { id: string; label: string }) => void;
}) {
  const t = useT();
  const online = useApp((s) => s.onlineDevices);
  const [asking, ask] = useState<{ id: string; label: string } | "all" | null>(null);
  const one = asking && asking !== "all" ? asking : undefined;
  const buttonOf = (id: string) => `out-${p.id}-${id}`;
  const devices = p.devices || [];
  if (!devices.length) return null;
  return (
    <>
      <h3>{t("Devices: {n} of {max}", { n: devices.length, max: p.max_devices ?? LIMITS.devices.default })}</h3>
      <ul className="devs">
        {devices.map((device) => {
          const here = online.includes(device.id);
          const label = deviceName(device.device);
          return (
            <li key={device.id}>
              <span className={`dot${here ? " on" : ""}`} />
              <span className="dname">
                <bdi>{label}</bdi>
                <br />
                <span className="small">
                  {here
                    ? t("signed in {when} · online now", { when: ago(device.created_at) })
                    : t("signed in {when} · active {active}", {
                        when: ago(device.created_at),
                        active: ago(device.last_seen),
                      })}
                </span>
              </span>
              {device.id === session ? (
                <span className="small">{t("this device")}</span>
              ) : (
                <button
                  type="button"
                  className="btn small-btn"
                  id={buttonOf(device.id)}
                  disabled={busy}
                  aria-label={t("Sign out {device}", { device: label })}
                  onClick={() => ask({ id: device.id, label })}
                >
                  {t("Sign out")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {devices.filter((device) => device.id !== session).length > 1 && (
        <button type="button" className="btn small-btn" id={buttonOf("all")} disabled={busy} onClick={() => ask("all")}>
          {mine ? t("Sign out my other devices") : t("Sign out all of them")}
        </button>
      )}
      {asking && (
        <ConfirmBox
          key={one?.id || "all"}
          danger
          yes={t("Sign out")}
          busy={busy}
          from={buttonOf(one?.id || "all")}
          onYes={() => {
            ask(null);
            signOut(one);
          }}
          onNo={() => ask(null)}
        >
          {one
            ? withNames(t("Sign {name} out on {device}? They need a new invitation or a code to come back there."), {
                name: p.name,
                device: one.label,
              })
            : withNames(t("Sign {name} out on all other devices? Each needs a new invitation or a code."), {
                name: p.name,
              })}
        </ConfirmBox>
      )}
    </>
  );
}

/** A person's invitation: whether one is waiting, making a new one (asking: that box is open), and cancelling it. from: the
 *  id of the button that opens the box. */
export function Invitation({
  p,
  asking,
  busy,
  from,
  onAsk,
  onEnd,
  ...form
}: { asking: boolean; onAsk: () => void; onEnd: () => void } & FormProps) {
  const t = useT();
  const state = () => {
    if (p.invite) return t("One is waiting. It works once, until {when}.", { when: until(p.invite.expires_at) });
    if (p.devices?.length)
      return t(
        "Not needed while they are signed in: they can add their own phones with a code. Lost phone? Sign it out above first.",
      );
    return t("They need one to get in.");
  };
  return (
    <>
      <h3>{t("Invitation")}</h3>
      <p className="small">{state()}</p>
      {asking ? (
        <InvitationForm p={p} busy={busy} from={from} {...form} />
      ) : (
        <div className="row">
          <button type="button" className="btn small-btn" id={from} onClick={onAsk}>
            {t("New invitation…")}
          </button>
          {p.invite && (
            <button type="button" className="btn small-btn" disabled={busy} onClick={onEnd}>
              {t("Cancel the invitation")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

type FormProps = {
  p: Person;
  busy: boolean;
  from: string;
  validFor: number; // in days
  onValidFor: (days: number) => void;
  onMake: () => void;
  onKeepRole: () => void; // they are not to be an owner after all
  onCancel: () => void;
};
/** Asks how long a new invitation is to work, before it is made. */
function InvitationForm({ p, busy, from, validFor, onValidFor, onMake, onKeepRole, onCancel }: FormProps) {
  const t = useT();
  const offered = p.role !== "owner" && !!p.owner_until; // also after the time ran out, an invitation makes them an owner
  return (
    <ConfirmBox
      label={t("Invitation")}
      yes={offered ? t("Make the owner’s invitation") : t("Make the invitation")}
      busy={busy}
      from={from}
      onYes={onMake}
      onNo={onCancel}
      more={
        <>
          {offered && (
            <>
              <p>
                <b>
                  {withNames(
                    t(
                      "This invitation makes {name} an owner once they create a passkey, and gives them at least another week for it.",
                    ),
                    { name: p.name },
                  )}
                </b>{" "}
                {t("Owners can invite and remove people, change the settings and delete places.")}
              </p>
              <button type="button" className="btn small-btn" disabled={busy} onClick={onKeepRole}>
                {t("Not an owner: keep “{role}”", { role: t(ROLE[p.role]) })}
              </button>
            </>
          )}
          {p.invite && <p className="small">{t("The one that is waiting stops working.")}</p>}
          <Pick
            label={t("Works for")}
            value={validFor}
            options={DAYS.map((n) => [n, days(n)])}
            onChange={onValidFor}
            autoFocus
          />
        </>
      }
    >
      {p.role === "owner" &&
        withNames(
          t(
            "For an owner who lost their passkey: with this link {name} creates a new one. Then the old passkeys stop working and their other devices are signed out.",
          ),
          { name: p.name },
        )}
    </ConfirmBox>
  );
}
