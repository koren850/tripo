// People: you and this device (You.tsx), who else is on the trip, and letting others in. Owners manage it all; everyone
// else sees names. Contract: docs/CONTRACTS.md, "Signing in".
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { norm } from "../../lib/search";
import { personColor } from "../../lib/places";
import { isVisitor, useRoster } from "../../lib/roster";
import { Visiting } from "./Visiting";
import { t as tt, tn, useT } from "../../i18n";
import { peopleApi, tripKeys, type Allow, type Me, type Person, type Role } from "./api";
import { Assistants } from "./Assistants";
import { AddPerson, GroupLink, PersonLink } from "./Invite";
import { PasskeyCard, Passkeys } from "./Passkeys";
import { PersonRow, type Shown, type Stays } from "./PersonRow";
import { LangPicker, You } from "./You";
import { useFocusAfterRow } from "./focus";
import { sure } from "./sure";
import { ConfirmBox, ROLE, Wrong, ago, useList, useWork } from "./ui";

/** What the screen needs from the page it is on: it knows nothing of the trip's data. */
export type PeopleProps = {
  tripId: string;
  me: Me;
  session: string | null; // this device's id (`sid` in the socket's hello)
  onAccess: () => void; // the person's rights may have changed: GET docs again
  onLeft: () => void; // signed out here: remove the trip from this device
  watch?: (on: boolean) => void; // tell the socket "people:on" / "people:off", so that `tick` moves while this is open
  allow?: Allow; // what the trip's settings let assistants do
  allowAt?: number; // the version of the settings that says so
  stays?: Stays; // where everyone sleeps (for owners), if the trip has stays
};

/** The list as it was when this screen was last open: shown until the new one is here. */
let lastSeen: { tripId: string; owner: boolean; list: Person[] } | null = null;

type Named = { id: string; name: string; role?: Role };
/** A person as everyone sees them: a name, and what they may do once that is known. */
const Row = ({ p }: { p: Named }) => {
  const t = useT();
  return (
    <div className="prow ptop">
      <bdi className="achip" style={{ background: personColor(p.id) || undefined }}>
        {p.name}
      </bdi>
      <span className="small">{p.role ? t(ROLE[p.role]) : ""}</span>
    </div>
  );
};
/** Until an owner has the list: someone whose name the app knows anyway, as high as their row will be. */
const Known = ({ p, stays }: { p: Named; stays?: Stays }) => {
  const sleepsAt = stays?.nameOf(p.id);
  return (
    <div className="prow">
      <div className="phead">
        <span className="ptop">
          <bdi className="achip" style={{ background: personColor(p.id) || undefined }}>
            {p.name}
          </bdi>
        </span>
      </div>
      {sleepsAt && <p className="small pstayline">{sleepsAt}</p>}
    </div>
  );
};

/** In a group larger than this, only the first are shown, with a search for a name and a button for all of them. */
const MANY = 12;
const FIRST = 8;
/** The others on the trip. */
function Others({ people, row }: { people: Named[]; row: (p: Named) => ReactNode }) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [all, setAll] = useState(() => people.some((p) => p.id === useApp.getState().personAsked)); // one of them is looked for
  if (!people.length) return null;
  const many = people.length > MANY;
  const wanted = norm(typed);
  const found = many && wanted ? people.filter((p) => norm(p.name).includes(wanted)) : people;
  const shown = many && !all && !wanted ? found.slice(0, FIRST) : found;
  return (
    <>
      <h3>{t("The others")}</h3>
      {many && (
        <input
          type="search"
          className="asearch"
          id="findPerson"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={t("Find someone…")}
          aria-label={t("Find someone…")}
        />
      )}
      {shown.map(row)}
      {!shown.length && <p role="status">{t("Nothing matches “{q}”.", { q: typed.trim() })}</p>}
      {shown.length < found.length && (
        <button type="button" className="btn" id="allPeople" onClick={() => setAll(true)}>
          {t("Show all")}
        </button>
      )}
    </>
  );
}

/** The people of a trip, with what each viewer may see and do. */
export function PeopleScreen({ tripId, me, session, onAccess, onLeft, watch, allow, allowAt, stays }: PeopleProps) {
  const t = useT();
  const tick = useApp((s) => s.peopleTick);
  const owner = me.role === "owner";
  const visiting = isVisitor(me.id);
  const keys = useMemo(() => tripKeys(tripId), [tripId]);
  const { list: fresh, got, failed, load, asked } = useList(useCallback(() => peopleApi(tripId).list(), [tripId]));
  const known = lastSeen?.tripId === tripId && lastSeen.owner === owner ? lastSeen.list : null;
  const list = fresh || known;
  useEffect(() => {
    if (fresh) lastSeen = { tripId, owner, list: fresh };
  }, [fresh]);
  const onFocus = useFocusAfterRow(list, "invitePerson");
  const [link, setLink] = useState<(Shown & { asked: number }) | null>(null);
  const onLink = (made: Shown) => setLink({ ...made, asked: asked() });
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

  const roster = useRoster();
  const here = list?.filter((p) => !p.revoked_at) || [];
  const people = here.filter((p) => p.role !== "assistant");
  // Until there is a list: the names the app knows anyway. (An owner before the passkey acts as a viewer: `me.role`.)
  const myRole = people.find((p) => p.id === me.id)?.role ?? (me.passkey === "confirm" ? "owner" : (me.role as Role));
  const everyone: Named[] = list ? people : roster;
  const row = (known: Named) => {
    const p = people.find((x) => x.id === known.id);
    if (!owner) return <Row key={known.id} p={known} />;
    if (!p?.devices) return <Known key={known.id} p={known} stays={stays} />;
    return (
      <PersonRow
        key={p.id}
        tripId={tripId}
        p={p}
        mine={p.id === me.id}
        session={session}
        stays={stays}
        changed={changed}
        onLink={onLink}
        otherOwner={people.some((x) => x.id !== p.id && x.role === "owner" && !!x.passkeys)}
      />
    );
  };
  const gone = list?.filter((p) => p.revoked_at) || [];
  // The link shown, until a list asked for after it was made says that this invitation was used, cancelled or replaced.
  const invited = link && list?.find((p) => p.id === link.person.id);
  const linkWorks = !!link && (got <= link.asked || invited?.invite?.expires_at === link.expires_at);
  return (
    <div className="people" onFocus={onFocus}>
      {me.passkey && (
        <section className="pblock">
          <h3>{me.passkey === "create" ? t("Create your passkey") : t("Check your passkey")}</h3>
          <PasskeyCard need={me.passkey} tripId={tripId} onDone={changed} />
        </section>
      )}
      {visiting ? (
        <>
          <Visiting />
          <LangPicker />
        </>
      ) : (
        <You tripId={tripId} me={me} role={myRole} onLeft={onLeft}>
          {row({ id: me.id, name: me.name, role: myRole })}
        </You>
      )}
      {failed && (
        <div className="row pfailed">
          <Wrong text={failed} />
          <button type="button" className="btn small-btn" onClick={load}>
            {t("Try again")}
          </button>
        </div>
      )}
      {owner && <AddPerson tripId={tripId} onLink={onLink} changed={changed} />}
      {link && linkWorks && (
        <PersonLink
          shown={{ ...link, person: (got > link.asked && invited) || link.person }}
          onDone={() => setLink(null)}
        />
      )}
      <Others people={everyone.filter((p) => p.id !== me.id)} row={row} />
      {list && !owner && <p className="small">{t("Only owners can invite people and change what they can do.")}</p>}
      {list && !visiting && (
        <p className="small">
          {t(
            "Only the people here can open this trip, and the person who runs this website. Sharing a link to a place lets nobody else in.",
          )}
        </p>
      )}
      {owner && list && <GroupLink tripId={tripId} tick={got} changed={changed} />}
      {owner && list && (
        <>
          {!visiting && <Passkeys keys={keys} />}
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

/** Those who were removed, each with a button to bring them back. */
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
              <bdi>{p.name}</bdi>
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

/** "Sign everyone out", for when a phone or a link is in the wrong hands. */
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
      <h3>{t("Sign everyone out")}</h3>
      <p className="small">
        {t(
          "For when a phone or a link may be in the wrong hands. Every device except this one is signed out, and every invitation and the group link stop working. Owners come back with their passkey; everyone else needs a new invitation from you.",
        )}
      </p>
      {done && <p role="status">{done}</p>}
      {asking ? (
        <ConfirmBox
          danger
          label={t("Sign everyone out")}
          yes={t("Sign everyone out now")}
          busy={busy}
          from="everyoneOut"
          onYes={go}
          onNo={() => setAsking(false)}
          more={
            <label className="check">
              <input type="checkbox" checked={tokens} onChange={(e) => setTokens(e.target.checked)} />
              {t("Also end the addresses of assistants")}
            </label>
          }
        />
      ) : (
        <button
          type="button"
          className="btn danger"
          id="everyoneOut"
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
