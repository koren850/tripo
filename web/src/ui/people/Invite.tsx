// Letting people in, for owners: one person with an invitation of their own, or a group with one link and its QR code.
import { useCallback, useEffect, useRef, useState } from "react";
import { local } from "../../data/here";
import { useApp } from "../../data/store";
import { tripTitle } from "../../lib/trip";
import { t as tt, textLang, tn, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.ts";
import { Icon } from "../icons";
import { peopleApi, tripKeys, type NewLink, type Role } from "./api";
import { DEVICES, type Shown } from "./PersonRow";
import { sure } from "./sure";
import { useFocusBack } from "./focus";
import {
  ConfirmBox,
  DAYS,
  LinkBox,
  Pick,
  ROLE,
  ROLE_MEANS,
  Wrong,
  days,
  until,
  useList,
  useWork,
  withNames,
} from "./ui";

/** What goes with a link that is sent to someone. */
const message = () =>
  tt("Join our trip map: {title}. Open this link and press “Join the trip”.", { title: tripTitle() });

/** A personal invitation that was just made. */
export function PersonLink({ shown, onDone }: { shown: Shown; onDone: () => void }) {
  const t = useT();
  const { person: p } = shown;
  const owner = p.role === "owner" || !!p.owner_until;
  return (
    <LinkBox
      key={shown.join}
      title={withNames(t("Invitation for {name}"), { name: p.name })}
      link={shown.join}
      message={message()}
      scan
      from={shown.from}
      onDone={onDone}
    >
      <p>
        {withNames(
          t(
            "Send it only to {name}, or let them scan it. It works once, until {when}; looking at it doesn’t use it up.",
            { when: until(shown.expires_at) },
          ),
          { name: p.name },
        )}
      </p>
      {owner && <p>{t("It is an owner’s invitation: the app then asks them to create a passkey.")}</p>}
    </LinkBox>
  );
}

const roles = (list: Role[]) => list.map((r) => [r, tt(ROLE[r])] as [Role, string]);

type AddProps = { tripId: string; onLink: (made: Shown) => void; changed: () => void };
/** "Invite someone": a button on top of the people, and in its place the form. */
export function AddPerson(props: AddProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (open) return <AddForm {...props} onClose={() => setOpen(false)} />;
  return (
    <button type="button" className="btn primary" id="invitePerson" onClick={() => setOpen(true)}>
      <Icon n="plus" size={20} sw={2.4} />
      {t("Invite someone")}
    </button>
  );
}
/** The form of "Invite someone": adds the person and hands their link to onLink. */
function AddForm({ tripId, onLink, changed, onClose }: AddProps & { onClose: () => void }) {
  const t = useT();
  useFocusBack("invitePerson");
  const { busy, problem, run } = useWork();
  const langs = useApp((s) => s.langs);
  const cancel = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("editor"); // (friends add places too; an owner can choose less)
  const [lang, setLang] = useState(() => textLang()); // (English: they get the one of their browser, see worker/join.ts)
  const [maxDevices, setMaxDevices] = useState<number>(LIMITS.devices.default);
  const [validFor, setValidFor] = useState<number>(LIMITS.inviteDays.default);
  const add = async () => {
    const r = await run(() =>
      sure(tripKeys(tripId), () =>
        peopleApi(tripId).add({ name, role, lang, max_devices: maxDevices, days: validFor }),
      ),
    );
    if (r) {
      onClose();
      onLink({ ...r, from: "invitePerson" });
    }
    changed();
  };
  return (
    <form
      className="pblock"
      id="addPerson"
      onKeyDown={(e) => {
        // Escape closes it like Cancel. A name that was typed doesn't go with one key: the first Escape only leaves its field.
        if (e.key !== "Escape" || e.nativeEvent.isComposing || busy) return;
        e.preventDefault();
        if (name.trim() && e.target instanceof HTMLInputElement) cancel.current?.focus();
        else onClose();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <h3>{t("Invite someone")}</h3>
      <label className="pfield">
        {t("Name")}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          autoComplete="off"
          enterKeyHint="done"
          autoFocus
        />
      </label>
      <div className="pfields rolefirst">
        <Pick
          label={t("What they can do")}
          value={role}
          options={roles(["viewer", "member", "editor", "owner"])}
          onChange={setRole}
        />
        <Pick
          label={t("Invitation works for")}
          value={validFor}
          options={DAYS.map((d) => [d, days(d)])}
          onChange={setValidFor}
        />
        <Pick
          label={t("Devices allowed")}
          value={maxDevices}
          options={DEVICES.map((d) => [d, String(d)])}
          onChange={setMaxDevices}
        />
        {langs.length > 1 && (
          <Pick label={t("Language")} value={lang} options={langs.map((l) => [l.code, l.name])} onChange={setLang} />
        )}
      </div>
      <p className="small">{t(ROLE_MEANS[role])}</p>
      <Wrong text={problem} />
      <div className="row">
        <button className="btn primary" disabled={busy || !name.trim()}>
          {t("Make their invitation")}
        </button>
        <button type="button" className="btn" ref={cancel} onClick={onClose}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

const CAPS = [5, 10, 20, 50, 100, 200];
/** One link for many people. Off until an owner makes one; a new one ends the one before. tick: changes when it may have
 *  ended. */
export function GroupLink({ tripId, tick, changed }: { tripId: string; tick: number; changed: () => void }) {
  const t = useT();
  const api = peopleApi(tripId);
  const { busy, problem, run } = useWork();
  const { list, got, failed, load, asked } = useList(useCallback(() => peopleApi(tripId).invites(), [tripId]));
  const live = list?.find((i) => !i.person_id);
  const [shown, setShown] = useState<(NewLink & { asked: number }) | null>(null);
  const [making, setMaking] = useState(false);
  const [role, setRole] = useState<Role>("editor");
  const [validFor, setValidFor] = useState<number>(LIMITS.inviteDays.default);
  const [cap, setCap] = useState(20);
  useEffect(() => {
    load();
  }, [load, tick]);
  const make = async () => {
    const r = await run(() => sure(tripKeys(tripId), () => api.groupLink({ role, days: validFor, max_uses: cap })));
    if (r) {
      setShown({ ...r, asked: asked() });
      local.set("invited", "1"); // ticks a new trip's first step (home/Checklist.tsx)
      setMaking(false);
    }
    load();
    changed();
  };
  return (
    <section className="pblock" id="groupLink">
      <h3>{t("One link for the group")}</h3>
      <p className="small">
        {t(
          "For a group chat, or to scan from your screen. Everyone who opens it types a name and joins. Whoever gets the link can join, so give it an end and turn it off when all are in.",
        )}
      </p>
      <Wrong text={failed} />
      {shown && (got <= shown.asked || live?.expires_at === shown.expires_at) && (
        <LinkBox
          title={t("Link for the group")}
          level="h4"
          from="makeGroupLink"
          link={shown.join}
          message={message()}
          scan
          onDone={() => setShown(null)}
        >
          <p>{t("Works until {when}.", { when: until(shown.expires_at) })}</p>
        </LinkBox>
      )}
      {live && (
        <p>
          {t("On: {role}, until {when}. {used} of {max} used.", {
            role: t(ROLE[live.role || "viewer"]),
            when: until(live.expires_at),
            used: live.uses,
            max: live.max_uses,
          })}
        </p>
      )}
      {making && (
        <ConfirmBox
          label={t("One link for the group")}
          yes={t("Make the link")}
          busy={busy}
          from="makeGroupLink"
          onYes={make}
          onNo={() => setMaking(false)}
          more={
            <>
              <div className="pfields rolefirst">
                <Pick
                  label={t("What they can do")}
                  value={role}
                  options={roles(["viewer", "member", "editor"])}
                  onChange={setRole}
                  autoFocus
                />
                <Pick
                  label={t("Works for")}
                  value={validFor}
                  options={DAYS.map((d) => [d, days(d)])}
                  onChange={setValidFor}
                />
                <Pick
                  label={t("For at most")}
                  value={cap}
                  options={CAPS.map((c) => [c, tn(c, "{n} person", "{n} people")])}
                  onChange={setCap}
                />
              </div>
              <p className="small">{t(ROLE_MEANS[role])}</p>
            </>
          }
        >
          {live && t("The link that is on now stops working.")}
        </ConfirmBox>
      )}
      <Wrong text={problem} />
      {!making && list && (
        <div className="row">
          <button
            type="button"
            className="btn"
            id="makeGroupLink"
            onClick={() => {
              setMaking(true);
              setShown(null);
            }}
          >
            {live ? t("Make a new link…") : t("Make a group link…")}
          </button>
          {live && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={async () => {
                if (await run(() => api.endInvite(live.id), t("The group link is off"))) {
                  setShown(null);
                  document.getElementById("makeGroupLink")?.focus(); // (this button goes with the link)
                }
                load();
              }}
            >
              {t("Turn it off")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
