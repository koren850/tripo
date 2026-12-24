// One person, as an owner sees them: how they get in (invitation, devices), what they may do, and removing them.
import { useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { personColor } from "../../lib/places";
import { tn, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.js";
import { peopleApi, tripKeys, type Person, type Role } from "./api";
import { sure } from "./sure";
import { DAYS, Pick, ROLE, ROLE_MEANS, Wrong, ago, days, until, useWork } from "./ui";

/** An invitation to show once. */
export type Shown = { person: Person; join: string; expires_at: number };
const ROLES: Role[] = ["viewer", "member", "editor", "owner"];
/** The numbers of devices to choose from. */
export const DEVICES = Array.from({ length: LIMITS.devices.max }, (_, i) => i + 1);

type Props = {
  tripId: string;
  p: Person;
  mine: boolean;
  session: string | null;
  otherOwner: boolean; // otherOwner: the trip has an owner with a passkey besides this one
  stay?: ReactNode;
  changed: () => Promise<void>; // changed: done when the list is there again
  onLink: (l: Shown) => void;
};
/** One person, with what an owner can do. */
export function PersonRow({ tripId, p, mine, session, otherOwner, stay, changed, onLink }: Props) {
  const t = useT();
  const api = peopleApi(tripId);
  const { busy, problem, run } = useWork();
  const langs = useApp((s) => s.langs);
  const online = useApp((s) => s.onlineDevices);
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<null | "remove" | "invite" | "rename" | Role>(null);
  const [name, setName] = useState(p.name);
  const [inviteDays, setInviteDays] = useState<number>(LIMITS.inviteDays.default);
  const devices = p.devices || [];
  const on = devices.filter((d) => online.includes(d.id)).length;
  const waiting = !!p.owner_until && p.owner_until > Date.now();
  const role: Role = waiting ? "owner" : p.role;
  const lastOwner = p.role === "owner" && !otherOwner;
  const offered = p.role !== "owner" && !!p.owner_until; // offered: also after the time ran out, an invitation makes them an owner
  const owns = p.role === "owner" || waiting;
  /** Every change here may ask for the passkey first; the server decides which. */
  const act = async (work: () => Promise<unknown>, done: string) => {
    if (await run(() => sure(tripKeys(tripId), work), done)) setAsk(null);
    changed();
  };
  const invite = async () => {
    const link = await run(() => sure(tripKeys(tripId), () => api.invite(p.id, inviteDays)));
    if (link) {
      setAsk(null);
      onLink({ person: p, ...link });
    }
    changed();
  };
  /** No longer to be an owner. The invitation box stays open, for an ordinary one. */
  const keepRole = async () => {
    if (
      !(await run(async () => {
        await sure(tripKeys(tripId), () => api.change(p.id, { role: p.role }));
        await changed();
        return true;
      }, t("Saved")))
    )
      changed();
  };
  const setRole = (r: Role) => {
    if (r === role) return;
    if (r === "owner" || p.role === "owner") setAsk(r);
    else act(() => api.change(p.id, { role: r }), t("Saved"));
  };
  const state = devices.length
    ? on
      ? tn(on, "{n} online", "{n} online")
      : t("active {when}", { when: ago(devices[0].last_seen ?? devices[0].created_at) })
    : p.invite
      ? t("invited")
      : t("not signed in");

  return (
    <article className="prow">
      <button
        type="button"
        className="ptop phead"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setAsk(null);
        }}
      >
        <span className="achip" style={{ background: personColor(p.id) || undefined }}>
          {p.name}
        </span>
        <span className="small">
          {t(ROLE[p.role])}
          {mine ? ` · ${t("you")}` : ""}
        </span>
        <span className={`pon${on ? " on" : ""}`}>{state}</span>
      </button>
      {waiting && (
        <p className="small">
          {t("Becomes an owner after creating a passkey, until {when}. The app asks {name} for it.", {
            when: until(p.owner_until!),
            name: p.name,
          })}
        </p>
      )}
      {p.owner_until && !waiting && (
        <p className="small">
          {t(
            "Didn’t create a passkey in time to become an owner. A new invitation, or choosing Owner again, gives {name} at least another week.",
            { name: p.name },
          )}
        </p>
      )}
      {stay}
      {open && (
        <div className="pbody">
          {devices.length > 0 && (
            <>
              <h4>{t("Devices: {n} of {max}", { n: devices.length, max: p.max_devices ?? LIMITS.devices.default })}</h4>
              <ul className="devs">
                {devices.map((d) => {
                  const here = online.includes(d.id);
                  const label = d.device || t("Device");
                  return (
                    <li key={d.id}>
                      <span className={`dot${here ? " on" : ""}`} />
                      <span className="dname">
                        {label}
                        <br />
                        <span className="small">
                          {here
                            ? t("signed in {when} · online now", { when: ago(d.created_at) })
                            : t("signed in {when} · active {active}", {
                                when: ago(d.created_at),
                                active: ago(d.last_seen),
                              })}
                        </span>
                      </span>
                      {d.id === session ? (
                        <span className="small">{t("this device")}</span>
                      ) : (
                        <button
                          type="button"
                          className="btn small-btn"
                          disabled={busy}
                          aria-label={t("Sign out {device}", { device: label })}
                          onClick={() =>
                            act(() => api.signOut(p.id, d.id), t("Signed out {device}", { device: label }))
                          }
                        >
                          {t("Sign out")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {devices.filter((d) => d.id !== session).length > 1 && (
                <button
                  type="button"
                  className="btn small-btn"
                  disabled={busy}
                  onClick={() => act(() => api.signOut(p.id), t("Signed out"))}
                >
                  {mine ? t("Sign out my other devices") : t("Sign out all of them")}
                </button>
              )}
            </>
          )}
          {!mine && (
            <>
              <h4>{t("Invitation")}</h4>
              <p className="small">
                {p.invite
                  ? t("One is waiting. It works once, until {when}.", { when: until(p.invite.expires_at) })
                  : devices.length
                    ? t("Not needed while they are signed in: they can add their own phones with a code.")
                    : t("They need one to get in.")}
              </p>
              {ask === "invite" ? (
                <div className="rollbox">
                  {p.role === "owner" && (
                    <p className="small">
                      {t(
                        "For an owner who lost their passkey: with this link {name} creates a new one. Then the old passkeys stop working and their other devices are signed out.",
                        { name: p.name },
                      )}
                    </p>
                  )}
                  {offered && (
                    <>
                      <p>
                        <b>
                          {t(
                            "This invitation makes {name} an owner once they create a passkey, and gives them at least another week for it.",
                            { name: p.name },
                          )}
                        </b>{" "}
                        {t("Owners can invite and remove people, change the settings and delete places.")}
                      </p>
                      <button type="button" className="btn small-btn" disabled={busy} onClick={keepRole}>
                        {t("Not an owner: keep “{role}”", { role: t(ROLE[p.role]) })}
                      </button>
                    </>
                  )}
                  {p.invite && <p className="small">{t("The one that is waiting stops working.")}</p>}
                  <Pick
                    label={t("Works for")}
                    value={inviteDays}
                    options={DAYS.map((n) => [n, days(n)])}
                    onChange={setInviteDays}
                  />
                  <div className="row">
                    <button type="button" className="btn small-btn primary" disabled={busy} onClick={invite}>
                      {offered ? t("Make the owner’s invitation") : t("Make the invitation")}
                    </button>
                    <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>
                      {t("Cancel")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="row">
                  <button type="button" className="btn small-btn" onClick={() => setAsk("invite")}>
                    {t("New invitation…")}
                  </button>
                  {p.invite && (
                    <button
                      type="button"
                      className="btn small-btn"
                      disabled={busy}
                      onClick={() => act(() => api.endInvite(p.invite!.id), t("Invitation cancelled"))}
                    >
                      {t("Cancel the invitation")}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          <h4>{t("Access")}</h4>
          <div className="pfields">
            <Pick
              label={t("What they can do")}
              value={ask && ROLES.includes(ask as Role) ? (ask as Role) : role}
              disabled={busy || lastOwner}
              options={ROLES.map((r) => [r, t(ROLE[r])])}
              onChange={setRole}
            />
            <Pick
              label={t("Devices allowed")}
              value={p.max_devices ?? LIMITS.devices.default}
              disabled={busy}
              options={DEVICES.map((n) => [n, String(n)])}
              onChange={(n) => act(() => api.change(p.id, { max_devices: n }), t("Saved"))}
            />
            {langs.length > 1 && (
              <Pick
                label={t("Language")}
                value={p.lang}
                disabled={busy}
                options={langs.map((l) => [l.code, l.name])}
                onChange={(lang) => act(() => api.change(p.id, { lang }), t("Saved"))}
              />
            )}
          </div>
          <p className="small">
            {lastOwner
              ? t("The only owner with a passkey: make someone else an owner before changing this.")
              : t(ROLE_MEANS[role])}
          </p>
          {ask === "owner" && (
            <div className="rollbox">
              <p className="small">
                {t(
                  "Owners can do everything: invite and remove people, change the settings, delete places. {name} becomes one after creating a passkey, which the app asks for the next time it’s opened (within 7 days).",
                  { name: p.name },
                )}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn small-btn primary"
                  disabled={busy}
                  onClick={() => act(() => api.change(p.id, { role: "owner" }), t("Saved"))}
                >
                  {t("Make {name} an owner", { name: p.name })}
                </button>
                <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>
                  {t("Cancel")}
                </button>
              </div>
            </div>
          )}
          {ask && ask !== "owner" && ROLES.includes(ask as Role) && (
            <div className="rollbox">
              <p className="small">
                {mine
                  ? t(
                      "You will no longer be an owner, and your passkeys for this trip are deleted. Only another owner can undo this.",
                    )
                  : t(
                      "{name} will no longer be an owner, and their passkeys for this trip are deleted. They stay signed in.",
                      { name: p.name },
                    )}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn small-btn danger"
                  disabled={busy}
                  onClick={() => act(() => api.change(p.id, { role: ask as Role }), t("Saved"))}
                >
                  {t("Change it")}
                </button>
                <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>
                  {t("Cancel")}
                </button>
              </div>
            </div>
          )}
          {ask === "rename" && (
            <form
              className="rollbox"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && name.trim() !== p.name) act(() => api.change(p.id, { name }), t("Saved"));
                else setAsk(null);
              }}
            >
              <label className="pfield">
                {t("New name")}
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
              </label>
              <div className="row">
                <button className="btn small-btn primary" disabled={busy}>
                  {t("Save")}
                </button>
                <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>
                  {t("Cancel")}
                </button>
              </div>
            </form>
          )}
          {ask === "remove" && (
            <div className="rollbox">
              <p className="small">
                {t(
                  "{name} is signed out everywhere now and loses the saved trip. What they added stays, with their name.",
                  { name: p.name },
                )}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn small-btn danger"
                  disabled={busy}
                  onClick={() => act(() => api.remove(p.id), t("{name} removed", { name: p.name }))}
                >
                  {t("Remove {name}", { name: p.name })}
                </button>
                <button type="button" className="btn small-btn" onClick={() => setAsk(null)}>
                  {t("Keep")}
                </button>
              </div>
            </div>
          )}
          <Wrong text={problem} />
          {(!ask || ask === "invite") && (
            <div className="row">
              <button
                type="button"
                className="btn small-btn"
                onClick={() => {
                  setName(p.name);
                  setAsk("rename");
                }}
              >
                {t("Rename…")}
              </button>
              {!mine && !(owns && lastOwner) && (
                <button type="button" className="btn small-btn danger" onClick={() => setAsk("remove")}>
                  {t("Remove…")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
