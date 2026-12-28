// The host: whoever runs this site. Signing in with a passkey, the way back in with the setup secret, and giving a trip
// back to an owner who can't get in. Home shows these (web/src/ui/home/, and the host's own pages in its admin/); /setup is
// the plain page that does the first steps even if the app doesn't load.
import { useCallback, useEffect, useState } from "react";
import { t as tt, useT } from "../../i18n";
import { adminApi, type LogRow } from "../home/admin/api";
import { recall, whenHostLeaves } from "../home/remembered";
import { Problem, call, hostKeys, why, type NewLink } from "./api";
import { passkeySignIn } from "./GetIn";
import { makeKey } from "./Passkeys";
import { checkKey, sure } from "./sure";
import { ConfirmBox, LinkBox, Pick, Wrong, until, useWork, withNames } from "./ui";

/** need: "signin" (nobody is signed in as the host here), then what is left to do; null: the host, with a checked passkey. */
export type Host = {
  loading: boolean;
  failed: string | null;
  need: "signin" | "create" | "confirm" | null;
  /** Nobody runs this site yet: whoever has just put it online goes on at /setup. */
  unclaimed?: boolean;
  log: LogRow[];
  reload: () => Promise<void>;
};

/** Whether this device is the host's. Ask only where the host's things are shown: it costs a request. A device that was the
 *  host's last time starts as that, and an answer that doesn't come changes nothing. */
export function useHost(): Host {
  const [h, set] = useState<Omit<Host, "reload">>(() => {
    const wasHost = !!recall()?.host;
    return { loading: !wasHost, failed: null, need: wasHost ? null : "signin", log: [] };
  });
  const reload = useCallback(
    () =>
      call<{ passkey?: "create" | "confirm"; log?: LogRow[] }>("GET", "/api/host").then(
        (r) => set({ loading: false, failed: null, need: r.passkey || null, log: r.log || [] }),
        (e) =>
          set((old) =>
            e instanceof Problem && e.code === "unauthorized"
              ? { loading: false, failed: null, need: "signin", log: [], unclaimed: e.message === "setup" }
              : { ...old, loading: false, failed: why(e) },
          ),
      ),
    [],
  );
  useEffect(() => {
    reload();
    return whenHostLeaves(reload);
  }, [reload]);
  return { ...h, reload };
}

/** Everything until `host.need` is null. The setup secret is typed only on /setup (worker/host/page.js), never
 *  here. inTrip: on a page of a trip, where the passkey of the trip must not be taken for the host's. */
export function HostSignIn({ host, inTrip }: { host: Host; inTrip?: boolean }) {
  const t = useT();
  const byKey = useWork();
  if (host.loading) return <p className="status">{t("Loading…")}</p>;
  if (host.failed)
    return (
      <div className="row pfailed">
        <Wrong text={host.failed} />
        <button type="button" className="btn small-btn" onClick={host.reload}>
          {t("Try again")}
        </button>
      </div>
    );
  if (!host.need) return null;
  if (host.need !== "signin")
    return (
      <div className="getin">
        <h2>{host.need === "create" ? t("Create your passkey") : t("Check your passkey")}</h2>
        <p>
          {host.need === "create"
            ? t(
                "It’s your face, fingerprint or screen lock, and opens this site’s management from now on. If there were passkeys before, they stop working, your other devices are signed out, and your assistants’ addresses end.",
              )
            : t("Your face, fingerprint or screen lock shows that it’s you.")}
        </p>
        <Wrong text={byKey.problem} />
        <button
          type="button"
          className="btn primary"
          disabled={byKey.busy}
          onClick={async () => {
            await byKey.run(() => (host.need === "create" ? makeKey(hostKeys) : checkKey(hostKeys)));
            await host.reload();
          }}
        >
          {host.need === "create" ? t("Create my passkey") : t("Check my passkey")}
        </button>
      </div>
    );
  const signIn = async () => {
    const to = await byKey.run(() =>
      passkeySignIn({ host: inTrip }).catch((e) => {
        if (e.code === "forbidden")
          throw new Problem(
            "said",
            t("That’s your passkey for a trip. The admin has another one, for the whole site."),
          );
        if (e.code === "old_passkey")
          throw new Problem(
            "said",
            t("This passkey isn’t used here any more. Try another one, or ask for a new invitation."),
          );
        throw e;
      }),
    );
    if (to?.host) await host.reload();
    else if (to) location.assign(to.slug ? `/${to.slug}/` : "/");
  };
  return (
    <div className="getin">
      <h2>{t("Are you this site’s admin?")}</h2>
      <p>{t("The admin runs this site: makes trips, and helps owners who can’t get in.")}</p>
      <Wrong text={byKey.problem} />
      <button type="button" className={`btn${inTrip ? "" : " primary"}`} disabled={byKey.busy} onClick={signIn}>
        {t("Sign in with my passkey")}
      </button>
    </div>
  );
}

type OwnerLink = NewLink & { person: { name: string } };
type Owner = { id: string; name: string };
/** For an owner who lost every passkey: the host makes them an invitation. The trip's history shows it. me: what the host
 *  is called there, when they are in it: they are the last one to need this. */
export function OwnerRecovery({ trip, me, onClose }: { trip: Owner; me?: string; onClose: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [shown, setShown] = useState<OwnerLink | null>(null);
  const [owners, setOwners] = useState<Owner[] | null>(null);
  const [person, setPerson] = useState("");
  const load = useCallback(
    () =>
      run(async () => {
        const { people } = await adminApi.trip(trip.id);
        if (!people) throw new Problem("unavailable");
        const found = people.filter((p) => p.role === "owner" || p.will_own);
        found.sort((a, b) => Number(a.name === me) - Number(b.name === me) || Number(a.passkey) - Number(b.passkey));
        setOwners(found);
        setPerson(found[0]?.id || "");
      }),
    [run, trip.id, me],
  );
  useEffect(() => {
    load();
  }, [load]);
  const make = async () =>
    setShown(
      await run(() => sure(hostKeys, () => call<OwnerLink>("POST", `/api/trips/${trip.id}/owner-link`, { person }))),
    );
  if (shown)
    return (
      <LinkBox
        title={withNames(t("Invitation for {name}"), { name: shown.person.name })}
        link={shown.join}
        message={tt("Your way back into {title}: open this link, then create a new passkey.", { title: trip.name })}
        scan
        onDone={onClose}
      >
        <p>
          {withNames(
            t(
              "Send it only to {name}, or let them scan it. It works once, until {when}; looking at it doesn’t use it up.",
              { when: until(shown.expires_at) },
            ),
            { name: shown.person.name },
          )}
        </p>
      </LinkBox>
    );
  if (!owners)
    return (
      <>
        {!problem && <p className="status">{t("Loading…")}</p>}
        <Wrong text={problem} />
        {problem && (
          <button type="button" className="btn" onClick={load}>
            {t("Try again")}
          </button>
        )}
      </>
    );
  if (!owners.length) return <p>{t("This trip has no owner. Join it, and you are one.")}</p>;
  return (
    <>
      <ConfirmBox
        yes={t("Make the invitation")}
        busy={busy}
        onYes={make}
        onNo={onClose}
        more={
          owners.length > 1 && (
            <Pick
              label={t("For which owner?")}
              value={person}
              options={owners.map(({ id, name }) => [id, name])}
              onChange={setPerson}
            />
          )
        }
      >
        {withNames(
          t(
            "You get an invitation for {name}. With it they create a new passkey; their old ones stop working and their other devices are signed out. The trip’s history shows that you made it.",
          ),
          { name: owners.find(({ id }) => id === person)?.name },
        )}
      </ConfirmBox>
      <Wrong text={problem} />
    </>
  );
}
