// People: who is on the trip, letting others in, and this device. Owners manage it all; everyone else sees names, adds
// their own phones and can sign out. Contract: docs/CONTRACTS.md, "Signing in".
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { personColor } from "../../lib/places";
import { t as tt, tn, useT } from "../../i18n";
import { peopleApi, tripKeys, type Allow, type Me, type Person } from "./api";
import { Assistants } from "./Assistants";
import { AddPerson, GroupLink, PersonLink } from "./Invite";
import { PasskeyCard, Passkeys } from "./Passkeys";
import { PersonRow, type Shown } from "./PersonRow";
import { ThisDevice } from "./ThisDevice";
import { sure } from "./sure";
import { ROLE, Wrong, ago, useList, useWork } from "./ui";

/** What the screen needs from the page it is on: it knows nothing of the trip's data. */
export type PeopleProps = {
  tripId: string;
  me: Me;
  session: string | null; // session: this device's id (`sid` in the socket's hello)
  onAccess: () => void; // the person's rights may have changed: GET docs again
  onLeft: () => void; // signed out here: remove the trip from this device
  watch?: (on: boolean) => void; // tell the socket "people:on" / "people:off", so that `tick` moves while this is open
  allow?: Allow; // what the trip's settings let assistants do,
  allowAt?: number; // …as of this version of the settings
  stay?: (p: Person) => ReactNode; // where someone sleeps (owners), if the trip has stays
};

/** The people of a trip, with what each viewer may see and do. */
export function PeopleScreen({ tripId, me, session, onAccess, onLeft, watch, allow, allowAt, stay }: PeopleProps) {
  const t = useT();
  const tick = useApp((s) => s.peopleTick);
  const owner = me.role === "owner";
  const keys = useMemo(() => tripKeys(tripId), [tripId]);
  const { list, got, failed, load, asked } = useList(useCallback(() => peopleApi(tripId).list(), [tripId]));
  const [link, setLink] = useState<(Shown & { asked: number }) | null>(null);
  const onLink = (l: Shown) => setLink({ ...l, asked: asked() });
  useEffect(() => {
    load();
  }, [load, tick, owner]);
  useEffect(() => {
    watch?.(true);
    return () => watch?.(false);
  }, [watch]);
  const changed = () => {
    onAccess();
    return load();
  };

  const here = list?.filter((p) => !p.revoked_at) || [];
  const people = here.filter((p) => p.role !== "assistant");
  const gone = list?.filter((p) => p.revoked_at) || [];
  // The link shown, until a list asked for after it was made says that this invitation was used, cancelled or replaced.
  const invited = link && list?.find((p) => p.id === link.person.id);
  const linkWorks = !!link && (got <= link.asked || invited?.invite?.expires_at === link.expires_at);
  return (
    <div className="people">
      {me.passkey && (
        <section className="pblock">
          <h3>{me.passkey === "create" ? t("Create your passkey") : t("Check your passkey")}</h3>
          <PasskeyCard need={me.passkey} tripId={tripId} onDone={changed} />
        </section>
      )}
      {failed && (
        <div className="row pfailed">
          <Wrong text={failed} />
          <button type="button" className="btn small-btn" onClick={load}>
            {t("Try again")}
          </button>
        </div>
      )}
      {!list && !failed && <p className="status">{t("Loading…")}</p>}
      {link && linkWorks && (
        <PersonLink
          shown={{ ...link, person: (got > link.asked && invited) || link.person }}
          onDone={() => setLink(null)}
        />
      )}
      {people.map((p) =>
        owner && p.devices ? (
          <PersonRow
            key={p.id}
            tripId={tripId}
            p={p}
            mine={p.id === me.id}
            session={session}
            stay={stay?.(p)}
            changed={changed}
            onLink={onLink}
            otherOwner={people.some((x) => x.id !== p.id && x.role === "owner" && !!x.passkeys)}
          />
        ) : (
          <div key={p.id} className="prow ptop">
            <span className="achip" style={{ background: personColor(p.id) || undefined }}>
              {p.name}
            </span>
            <span className="small">
              {t(ROLE[p.role])}
              {p.id === me.id ? ` · ${t("you")}` : ""}
            </span>
          </div>
        ),
      )}
      {list && !owner && <p className="small">{t("Only owners can invite people and change what they can do.")}</p>}
      {owner && list && (
        <>
          <AddPerson tripId={tripId} onLink={onLink} changed={changed} />
          <GroupLink tripId={tripId} tick={got} changed={changed} />
        </>
      )}
      <ThisDevice tripId={tripId} me={me} onLeft={onLeft} />
      {owner && list && (
        <>
          <Passkeys keys={keys} />
          <Assistants
            tripId={tripId}
            list={here.filter((p) => p.role === "assistant")}
            got={got}
            asked={asked}
            allow={allow}
            allowAt={allowAt}
            changed={changed}
          />
          {gone.length > 0 && <Removed tripId={tripId} list={gone} changed={changed} />}
          <EveryoneOut tripId={tripId} changed={changed} />
        </>
      )}
    </div>
  );
}

function Removed({ tripId, list, changed }: { tripId: string; list: Person[]; changed: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  return (
    <details className="pblock">
      <summary>{t("Removed people")}</summary>
      <ul className="devs">
        {list.map((p) => (
          <li key={p.id}>
            <span className="dname">
              {p.name}
              <br />
              <span className="small">{t("removed {when}", { when: ago(p.revoked_at) })}</span>
            </span>
            <button
              type="button"
              className="btn small-btn"
              disabled={busy}
              aria-label={t("Bring back {name}", { name: p.name })}
              onClick={async () => {
                await run(
                  () => sure(tripKeys(tripId), () => peopleApi(tripId).restore(p.id)),
                  p.role === "assistant"
                    ? tt("{name} is back and needs a new address", { name: p.name })
                    : tt("{name} is back and needs a new invitation", { name: p.name }),
                );
                changed();
              }}
            >
              {t("Bring back")}
            </button>
          </li>
        ))}
      </ul>
      <Wrong text={problem} />
    </details>
  );
}

function EveryoneOut({ tripId, changed }: { tripId: string; changed: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [asking, setAsking] = useState(false);
  const [tokens, setTokens] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const go = async () => {
    const r = await run(() => sure(tripKeys(tripId), () => peopleApi(tripId).signEveryoneOut(tokens)));
    if (r) {
      setAsking(false);
      setDone(tn(r.signedOut, "{n} device signed out.", "{n} devices signed out."));
    }
    changed();
  };
  return (
    <section className="danger-zone">
      <h4>{t("Sign everyone out")}</h4>
      <p className="small">
        {t(
          "For when a phone or a link may be in the wrong hands. Every device except this one is signed out, and every invitation and the group link stop working. Owners come back with their passkey; everyone else needs a new invitation from you.",
        )}
      </p>
      {done && <p role="status">{done}</p>}
      {asking ? (
        <div className="rollbox">
          <label>
            <input type="checkbox" checked={tokens} onChange={(e) => setTokens(e.target.checked)} />{" "}
            {t("Also end the addresses of assistants")}
          </label>
          <div className="row">
            <button type="button" className="btn danger" disabled={busy} onClick={go}>
              {t("Sign everyone out now")}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn danger"
          onClick={() => {
            setAsking(true);
            setDone(null);
          }}
        >
          {t("Sign everyone out…")}
        </button>
      )}
      <Wrong text={problem} />
    </section>
  );
}
