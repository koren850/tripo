// One person, as an owner sees them: how they get in (PersonAccess.tsx), what they may do, their name, and removing them.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { personColor } from "../../lib/places";
import { ownName, t as tt, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.ts";
import { Icon } from "../icons";
import { peopleApi, tripKeys, type Person, type Role } from "./api";
import { Devices, Invitation } from "./PersonAccess";
import { sure } from "./sure";
import { ConfirmBox, Pick, ROLE, ROLE_MEANS, Wrong, ago, until, useList, useWork, withNames } from "./ui";

/** An invitation to show once. from: the id of the button that made it. */
export type Shown = { person: Person; join: string; expires_at: number; from?: string };
/** Where people sleep. nameOf: what the stay of a person (by id) is called, "" for none. picker: the choice of another. */
export type Stays = { nameOf: (person: string) => string; picker: (person: string) => ReactNode };
const ROLES: Role[] = ["viewer", "member", "editor", "owner"];
/** The numbers of devices to choose from. */
export const DEVICES = Array.from({ length: LIMITS.devices.max }, (_, i) => i + 1);

/** What is being asked in an open row: one thing at a time. A role: whether to give it. */
type Ask = null | "remove" | "invite" | "rename" | Role;
const isRole = (ask: Ask): ask is Role => ROLES.includes(ask as Role);

/** Whether someone is here now, was here, or never got in. */
function presenceOf(p: Person, onlineNow: number) {
  const [latest] = p.devices || [];
  if (onlineNow) return tt("online"); // (a number would be of their devices, which are listed in the open row)
  if (latest) return tt("active {when}", { when: ago(latest.last_seen ?? latest.created_at) });
  return p.invite ? tt("invited") : tt("not signed in");
}

type Props = {
  tripId: string;
  p: Person;
  mine: boolean;
  session: string | null;
  otherOwner: boolean; // the trip has an owner with a passkey besides this one
  stays?: Stays;
  changed: () => Promise<void>; // done when the list is there again
  onLink: (l: Shown) => void;
};
/** One person, with what an owner can do. */
export function PersonRow({ tripId, p, mine, session, otherOwner, stays, changed, onLink }: Props) {
  const t = useT();
  const api = peopleApi(tripId);
  const { busy, problem, run } = useWork();
  const online = useApp((s) => s.onlineDevices);
  const [open, setOpen] = useState(() => useApp.getState().personAsked === p.id);
  const head = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (useApp.getState().personAsked !== p.id) return;
    useApp.setState({ personAsked: null }); // once
    head.current?.focus({ preventScroll: true });
    head.current?.scrollIntoView({ block: "center" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [ask, setAsk] = useState<Ask>(null);
  const [inviteDays, setInviteDays] = useState<number>(LIMITS.inviteDays.default);
  const onlineNow = (p.devices || []).filter((device) => online.includes(device.id)).length;
  const waiting = !!p.owner_until && p.owner_until > Date.now(); // for their passkey: then they are an owner
  const owns = p.role === "owner" || waiting;
  const lastOwner = p.role === "owner" && !otherOwner;
  const sleepsAt = stays?.nameOf(p.id);
  const close = () => setAsk(null);
  /** The id of a button or choice of this row, for the focus to come back to. */
  const at = (what: string) => `${what}-${p.id}`;
  /** Every change here may ask for the passkey first; the server decides which. */
  const act = async (work: () => Promise<unknown>, done: string) => {
    if (await run(() => sure(tripKeys(tripId), work), done)) setAsk(null);
    changed();
  };
  const change = (what: Parameters<typeof api.change>[1]) => act(() => api.change(p.id, what), t("Saved"));
  const invite = async () => {
    const link = await run(() => sure(tripKeys(tripId), () => api.invite(p.id, inviteDays)));
    if (link) {
      setAsk(null);
      onLink({ person: p, ...link, from: at("invite") });
    }
    changed();
  };
  /** No longer to be an owner. The invitation box stays open, for an ordinary one. */
  const keepRole = async () => {
    const kept = await run(async () => {
      await sure(tripKeys(tripId), () => api.change(p.id, { role: p.role }));
      await changed();
      return true;
    }, t("Saved"));
    if (!kept) changed();
  };

  return (
    <article className="prow">
      <button
        type="button"
        className="phead"
        ref={head}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setAsk(null);
        }}
      >
        <span className="ptop">
          <bdi className="achip" style={{ background: personColor(p.id) || undefined }}>
            {p.name}
          </bdi>
          <span className="small">{t(ROLE[p.role])}</span>
          <span className={`pon${onlineNow ? " on" : ""}`}>{presenceOf(p, onlineNow)}</span>
        </span>
      </button>
      {waiting && (
        <p className="small">
          {withNames(
            t("Becomes an owner after creating a passkey, until {when}. The app asks {name} for it.", {
              when: until(p.owner_until!),
            }),
            { name: p.name },
          )}
        </p>
      )}
      {p.owner_until && !waiting && (
        <p className="small">
          {withNames(
            t(
              "Didn’t create a passkey in time to become an owner. A new invitation, or choosing Owner again, gives {name} at least another week.",
            ),
            { name: p.name },
          )}
        </p>
      )}
      {!open && sleepsAt && (
        <p className="small pstayline">
          <Icon n="home" size={14} />
          <span className="sr">{t("Stays at")}</span> <bdi>{sleepsAt}</bdi>
        </p>
      )}
      {open && (
        <div className="pbody">
          {stays?.picker(p.id)}
          <Devices
            p={p}
            mine={mine}
            session={session}
            busy={busy}
            signOut={(device) =>
              device
                ? act(() => api.signOut(p.id, device.id), t("Signed out {device}", { device: device.label }))
                : act(() => api.signOut(p.id), t("Signed out"))
            }
          />
          {!mine && (
            <Invitation
              p={p}
              asking={ask === "invite"}
              from={at("invite")}
              busy={busy}
              validFor={inviteDays}
              onValidFor={setInviteDays}
              onAsk={() => setAsk("invite")}
              onMake={invite}
              onKeepRole={keepRole}
              onEnd={() => act(() => api.endInvite(p.invite!.id), t("Invitation cancelled"))}
              onCancel={close}
            />
          )}
          <Access
            p={p}
            role={waiting ? "owner" : p.role}
            mine={mine}
            asked={isRole(ask) ? ask : null}
            lastOwner={lastOwner}
            busy={busy}
            onAsk={setAsk}
            change={change}
          />
          {ask === "owner" && (
            <ConfirmBox
              yes={t("Make {name} an owner", { name: p.name })}
              busy={busy}
              from={at("role")}
              onYes={() => change({ role: "owner" })}
              onNo={close}
            >
              {withNames(
                t(
                  "Owners can do everything: invite and remove people, change the settings, delete places. {name} becomes one after creating a passkey, which the app asks for the next time it’s opened (within 7 days).",
                ),
                { name: p.name },
              )}
            </ConfirmBox>
          )}
          {isRole(ask) && ask !== "owner" && (
            <ConfirmBox
              danger
              yes={t("Change it")}
              busy={busy}
              from={at("role")}
              onYes={() => change({ role: ask })}
              onNo={close}
            >
              {mine
                ? t(
                    "You will no longer be an owner, and your passkeys for this trip are deleted. Only another owner can undo this.",
                  )
                : withNames(
                    t(
                      "{name} will no longer be an owner, and their passkeys for this trip are deleted. They stay signed in.",
                    ),
                    { name: p.name },
                  )}
            </ConfirmBox>
          )}
          {ask === "rename" && (
            <Rename
              name={p.name}
              busy={busy}
              from={at("rename")}
              onRename={(name) => change({ name })}
              onCancel={close}
            />
          )}
          {ask === "remove" && (
            <ConfirmBox
              danger
              yes={t("Remove {name}", { name: p.name })}
              no={t("Keep")}
              busy={busy}
              from={at("remove")}
              onYes={() => act(() => api.remove(p.id), t("{name} removed", { name: p.name }))}
              onNo={close}
              more={<GroupLinkOn tripId={tripId} changed={changed} />}
            >
              {withNames(
                t(
                  "{name} is signed out everywhere now and loses the saved trip. What they added stays, with their name.",
                ),
                { name: p.name },
              )}
            </ConfirmBox>
          )}
          <Wrong text={problem} />
          {(!ask || ask === "invite") && (
            <div className="row">
              <button type="button" className="btn small-btn" id={at("rename")} onClick={() => setAsk("rename")}>
                {t("Rename…")}
              </button>
              {!mine && !(owns && lastOwner) && (
                <button
                  type="button"
                  className="btn small-btn danger"
                  id={at("remove")}
                  onClick={() => setAsk("remove")}
                >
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

/** While someone is about to be removed: whoever has the group link could come straight back with it, so it can be turned off
 *  here too. Nothing when there is none. */
function GroupLinkOn({ tripId, changed }: { tripId: string; changed: () => Promise<void> }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const { list, load } = useList(useCallback(() => peopleApi(tripId).invites(), [tripId]));
  const live = list?.find((invite) => !invite.person_id);
  const line = useRef<HTMLParagraphElement>(null);
  const [off, setOff] = useState(false);
  useEffect(() => {
    load();
  }, [load]);
  if (!live && !off) return null;
  const turnOff = async () => {
    if (!(await run(() => peopleApi(tripId).endInvite(live!.id)))) return load();
    setOff(true);
    line.current?.focus(); // (the button goes)
    changed();
  };
  return (
    <>
      <div className="row linkon">
        <p className="small" id="linkStillOn" role="status" tabIndex={-1} ref={line}>
          {off ? t("The group link is off") : t("The group link is still on: whoever has it can join again.")}
        </p>
        {!off && (
          <button type="button" className="btn small-btn" disabled={busy} onClick={turnOff}>
            {t("Turn it off")}
          </button>
        )}
      </div>
      <Wrong text={problem} />
    </>
  );
}

/** What someone may do, on how many devices, and their language. role: what they are, or are to be with their passkey.
 *  asked: the role that is being asked about. Making an owner, or ending one, is asked first; the rest is saved at once. */
function Access({
  p,
  role,
  mine,
  asked,
  lastOwner,
  busy,
  onAsk,
  change,
}: {
  p: Person;
  role: Role;
  mine: boolean; // their own language is chosen in "You"
  asked: Role | null;
  lastOwner: boolean;
  busy: boolean;
  onAsk: (role: Role) => void;
  change: (what: { role?: Role; max_devices?: number; lang?: string }) => void;
}) {
  const t = useT();
  const langs = useApp((s) => s.langs);
  /** The trip's languages, and the one they chose themselves if it is another. */
  const langsFor = ({ lang }: Person) =>
    langs.some((l) => l.code === lang) ? langs : [...langs, { code: lang, name: ownName(lang) }];
  const chooseRole = (to: Role) => {
    if (to === role) return;
    if (to === "owner" || p.role === "owner") onAsk(to);
    else change({ role: to });
  };
  return (
    <>
      <h3>{t("Access")}</h3>
      <div className="pfields rolefirst">
        <Pick
          id={`role-${p.id}`}
          label={t("What they can do")}
          value={asked || role}
          disabled={busy || lastOwner}
          options={ROLES.map((r) => [r, t(ROLE[r])])}
          onChange={chooseRole}
        />
        <Pick
          label={t("Devices allowed")}
          value={p.max_devices ?? LIMITS.devices.default}
          disabled={busy}
          options={DEVICES.map((n) => [n, String(n)])}
          onChange={(n) => change({ max_devices: n })}
        />
        {!mine && langs.length > 1 && (
          <Pick
            label={t("Language")}
            value={p.lang}
            disabled={busy}
            options={langsFor(p).map((l) => [l.code, l.name])}
            onChange={(lang) => change({ lang })}
          />
        )}
      </div>
      <p className="small">
        {lastOwner
          ? t("The only owner with a passkey: make someone else an owner before changing this.")
          : t(ROLE_MEANS[role])}
      </p>
    </>
  );
}

function Rename({
  name,
  busy,
  from,
  onRename,
  onCancel,
}: {
  name: string;
  busy: boolean;
  from: string;
  onRename: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [typed, setTyped] = useState(name);
  return (
    <ConfirmBox
      label={t("New name")}
      yes={t("Save")}
      busy={busy}
      from={from}
      onYes={() => {
        if (typed.trim() && typed.trim() !== name) onRename(typed);
        else onCancel();
      }}
      onNo={onCancel}
      more={
        <label className="pfield">
          {t("New name")}
          <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={40} autoFocus />
        </label>
      }
    />
  );
}
