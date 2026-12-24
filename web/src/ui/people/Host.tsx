// The host: whoever runs this site. Signing in with a passkey, the way back in with the setup secret, the host's passkeys
// and log, and giving a trip back to an owner who can't get in. Home shows these (web/src/ui/home/); /setup is the plain
// page that does the first steps even if the app doesn't load.
import { useCallback, useEffect, useState } from "react";
import { t as tt, tk, useT } from "../../i18n";
import { Problem, call, hostKeys, why, type NewLink } from "./api";
import { passkeySignIn, type In } from "./GetIn";
import { Passkeys, makeKey } from "./Passkeys";
import { checkKey, sure } from "./sure";
import { LinkBox, Wrong, ago, until, useWork } from "./ui";

type LogRow = { at: number; action: string; detail: string | null };
/** need: "signin" (nobody is signed in as the host here), then what is left to do; null: the host, with a checked passkey. */
export type Host = {
  loading: boolean;
  failed: string | null;
  need: "signin" | "create" | "confirm" | null;
  log: LogRow[];
  reload: () => Promise<void>;
};

/** Whether this device is the host's. Ask only where the host's things are shown: it costs a request. */
export function useHost(): Host {
  const [h, set] = useState<Omit<Host, "reload">>({ loading: true, failed: null, need: "signin", log: [] });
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
  }, [reload]);
  return { ...h, reload };
}

/** Everything until `host.need` is null. onIn: a passkey of a trip, not the host's, was used. */
export function HostSignIn({
  host,
  onIn = (to) => location.assign(to.slug ? `/${to.slug}/` : "/"),
}: {
  host: Host;
  onIn?: (to: In) => void;
}) {
  const t = useT();
  const byKey = useWork();
  const bySecret = useWork();
  const [secret, setSecret] = useState("");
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
      passkeySignIn().catch((e) => {
        if (e.code === "old_passkey")
          throw new Problem(
            "said",
            t("This passkey isn’t used here any more. Try another one, or use the setup secret."),
          );
        throw e;
      }),
    );
    if (to?.host) await host.reload();
    else if (to) onIn(to);
  };
  const recover = async () => {
    const ok = await bySecret.run(() =>
      call("POST", "/setup", { secret: secret.trim() }).catch((e) => {
        if (e.code === "unauthorized") throw new Problem("said", t("That isn’t the setup secret."));
        if (e.code === "forbidden")
          throw new Problem(
            "said",
            t(
              "This site has no setup secret yet, or it’s too short. Set SETUP_SECRET, at least 20 characters, with: npx wrangler secret put SETUP_SECRET",
            ),
          );
        throw e;
      }),
    );
    if (ok) {
      setSecret("");
      await host.reload();
    }
  };
  return (
    <div className="getin">
      <h2>{t("Are you the host?")}</h2>
      <p>{t("The host runs this site: makes trips, and helps owners who can’t get in.")}</p>
      <Wrong text={byKey.problem} />
      <button type="button" className="btn primary" disabled={byKey.busy} onClick={signIn}>
        {t("Sign in with my passkey")}
      </button>
      <details>
        <summary>{t("First time here, or lost your passkey?")}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recover();
          }}
        >
          <label htmlFor="hostsecret">{t("Setup secret")}</label>
          <input
            id="hostsecret"
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            autoComplete="off"
            required
          />
          <p className="small">
            {t(
              "The long text you set when you put this site online (SETUP_SECRET). With it you create a new passkey, which replaces the older ones.",
            )}
          </p>
          <Wrong text={bySecret.problem} />
          <button className="btn" disabled={bySecret.busy || !secret.trim()}>
            {t("Continue")}
          </button>
        </form>
      </details>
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
  "trip created": tk("Trip created"),
  "trip active": tk("Trip brought back"),
  "trip archived": tk("Trip archived"),
  "trip deleted": tk("Trip deleted"),
};
/** The host's passkeys, what happened lately, and signing out. For a signed-in host. */
export function HostSecurity({ host }: { host: Host }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  return (
    <div className="people">
      <Passkeys keys={hostKeys} />
      <details className="pblock">
        <summary>{t("What happened lately")}</summary>
        <p className="small">
          {t(
            "If something here wasn’t you, change the setup secret, then use it to make a new passkey: that ends everyone else’s access as the host.",
          )}
        </p>
        <ul className="devs">
          {host.log.map((l, i) => (
            <li key={i}>
              <span className="dname">
                {LOG[l.action] ? t(LOG[l.action]) : l.action}
                {l.detail ? ` · ${l.detail}` : ""}
              </span>
              <span className="small">{ago(l.at)}</span>
            </li>
          ))}
        </ul>
      </details>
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
        {t("Sign out as host")}
      </button>
    </div>
  );
}

/** For an owner who lost every passkey: the host makes them an invitation. The trip's history shows it. */
export function OwnerRecovery({ trip }: { trip: { id: string; name: string } }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [asking, setAsking] = useState(false);
  const [shown, setShown] = useState<(NewLink & { person: { name: string } }) | null>(null);
  if (shown)
    return (
      <LinkBox
        title={t("Invitation for {name}", { name: shown.person.name })}
        link={shown.join}
        message={tt("Your way back into {title}: open this link, then create a new passkey.", { title: trip.name })}
        scan
        onDone={() => {
          setShown(null);
          setAsking(false);
        }}
      >
        <p>
          {t(
            "Send it only to {name}, or let them scan it. It works once, until {when}; looking at it doesn’t use it up.",
            { name: shown.person.name, when: until(shown.expires_at) },
          )}
        </p>
      </LinkBox>
    );
  if (!asking)
    return (
      <button type="button" className="btn" onClick={() => setAsking(true)}>
        {t("The owner can’t get in…")}
      </button>
    );
  return (
    <div className="rollbox">
      <p className="small">
        {t(
          "You get an invitation for the owner of “{title}”. With it they create a new passkey; their old ones stop working and their other devices are signed out. The trip’s history shows that you made it.",
          { title: trip.name },
        )}
      </p>
      <Wrong text={problem} />
      <div className="row">
        <button
          type="button"
          className="btn small-btn primary"
          disabled={busy}
          onClick={async () =>
            setShown(
              await run(() =>
                sure(hostKeys, () =>
                  call<NewLink & { person: { name: string } }>("POST", `/api/trips/${trip.id}/owner-link`, {}),
                ),
              ),
            )
          }
        >
          {t("Make the invitation")}
        </button>
        <button type="button" className="btn small-btn" onClick={() => setAsking(false)}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}
