// The host: whoever runs this site. Signing in with a passkey, the way back in with the setup secret, the host's passkeys
// and log, and giving a trip back to an owner who can't get in. Home shows these (web/src/ui/home/); /setup is the plain
// page that does the first steps even if the app doesn't load.
import { useCallback, useEffect, useState } from "react";
import { t as tt, tk, useT } from "../../i18n";
import { recall, whenHostLeaves } from "../home/remembered";
import { Problem, call, hostKeys, why, type NewLink } from "./api";
import { passkeySignIn } from "./GetIn";
import { Passkeys, makeKey } from "./Passkeys";
import { checkKey, sure } from "./sure";
import { ConfirmBox, LinkBox, Wrong, ago, until, useWork, withNames } from "./ui";

type LogRow = { at: number; action: string; detail: string | null };
/** need: "signin" (nobody is signed in as the host here), then what is left to do; null: the host, with a checked passkey. */
export type Host = {
  loading: boolean;
  failed: string | null;
  need: "signin" | "create" | "confirm" | null;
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
              ? { loading: false, failed: null, need: "signin", log: [] }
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

const LOG: Record<string, string> = {
  "setup secret used": tk("Setup secret used"),
  "host signed in": tk("Signed in with a passkey"),
  "host passkey created with the setup secret": tk("New passkey made with the setup secret"),
  "host passkey added": tk("Passkey added"),
  "host passkey removed": tk("Passkey removed"),
  "owner's invitation made": tk("Invitation for an owner made"),
  "trip opened as the host": tk("Trip opened as the admin"),
  "host joined a trip": tk("Joined a trip"),
  "trip created": tk("Trip created"),
  "assistant connected": tk("Assistant connected"),
  "assistant disconnected": tk("Assistant disconnected"),
  "assistant's address renewed": tk("New address for an assistant made"),
  "assistant may use every trip": tk("An assistant may work on every trip"),
  "assistant may use its own trips": tk("An assistant may only work on trips it made"),
  "assistant made a trip": tk("An assistant made a trip"),
  "trip active": tk("Trip brought back"),
  "trip archived": tk("Trip archived"),
  "trip deleted": tk("Trip deleted"),
};
const FIRST_ROWS = 6; // of the log, until the others are asked for
/** The host's passkeys, what happened lately, and signing out. For a signed-in host. */
export function HostSecurity({ host }: { host: Host }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [all, setAll] = useState(false);
  return (
    <div className="people">
      <Passkeys keys={hostKeys} host />
      <section className="pblock">
        <h3>{t("What happened lately")}</h3>
        <p className="small">
          {t(
            "If something here wasn’t you, change the setup secret, then use it to make a new passkey: that ends everyone else’s access as the admin.",
          )}
        </p>
        <ul className="devs">
          {(all ? host.log : host.log.slice(0, FIRST_ROWS)).map((l, i) => (
            <li key={i}>
              <span className="dname">
                {LOG[l.action] ? t(LOG[l.action]) : l.action}
                {l.detail && (
                  <>
                    {" · "}
                    <bdi>{l.detail}</bdi>
                  </>
                )}
              </span>
              <span className="small">{ago(l.at)}</span>
            </li>
          ))}
        </ul>
        {!all && host.log.length > FIRST_ROWS && (
          <button type="button" className="linkish" onClick={() => setAll(true)}>
            {t("Show all")}
          </button>
        )}
      </section>
      <Wrong text={problem} />
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={async () => {
          await run(() => call("DELETE", "/api/host"));
          await host.reload();
        }}
      >
        {t("Sign out as admin")}
      </button>
    </div>
  );
}

type OwnerLink = NewLink & { person: { name: string } };
/** For an owner who lost every passkey: the host makes them an invitation. The trip's history shows it. */
export function OwnerRecovery({ trip, onClose }: { trip: { id: string; name: string }; onClose: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [shown, setShown] = useState<OwnerLink | null>(null);
  const make = async () =>
    setShown(await run(() => sure(hostKeys, () => call<OwnerLink>("POST", `/api/trips/${trip.id}/owner-link`, {}))));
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
  return (
    <>
      <ConfirmBox yes={t("Make the invitation")} busy={busy} onYes={make} onNo={onClose}>
        {withNames(
          t(
            "You get an invitation for the owner of “{title}”. With it they create a new passkey; their old ones stop working and their other devices are signed out. The trip’s history shows that you made it.",
          ),
          { title: trip.name },
        )}
      </ConfirmBox>
      <Wrong text={problem} />
    </>
  );
}
