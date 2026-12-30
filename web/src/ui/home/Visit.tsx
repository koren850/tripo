// A trip that the host isn't in: opening it all the same, and joining it. Opening shows the host to nobody; whoever joins is
// one of its people like the others. The server's side: worker/host/visits.ts.
import { useEffect, useRef, useState } from "react";
import { myTrips, remember } from "../../data/here";
import { lang, t as tt, useT } from "../../i18n";
import { Problem, call, hostKeys, why } from "../people/api";
import { passkeySignIn } from "../people/GetIn";
import { PasskeyCard, notNow } from "../people/Passkeys";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import { joinHere, noteVisit, site } from "./api";
import { nameOf } from "./cards";
import { Step } from "./Step";
import type { HomeItem } from "./useTrips";

type Opened = { id: string; slug: string; as: "person" | "host"; inPlace?: true };
/** Open a trip as the host: after this its page opens on this device. manage: also when this device is in the trip as somebody
 *  who isn't an owner; it is theirs again once they leave the visit (people/Visiting.tsx), or some hours later. */
export async function visit(id: string, manage = false) {
  const opened = await call<Opened>("POST", `/api/trips/${id}/visit`, manage ? { manage } : {});
  noteVisit(id, opened.as === "host" && !opened.inPlace);
  return opened;
}
const pageOf = ({ slug }: { slug?: string | null }) => (slug ? `/${slug}/` : "/");

/** #open/<id or address>: the way in from /setup and from a trip's own address. It leaves no step in the browser's history,
 *  so Back from the trip leads to the trips. trip: undefined when it isn't in the list; that may be older than the trip, so lookAgain asks
 *  for the list once more before this says so. */
export function OpenTrip({
  trip,
  lookAgain,
  onBack,
}: {
  trip?: HomeItem;
  lookAgain: () => Promise<void>;
  onBack: () => void;
}) {
  const t = useT();
  const [problem, setProblem] = useState<string | null>(null);
  const [looked, setLooked] = useState(false);
  const open = (id: string) => {
    setProblem(null);
    visit(id).then(
      (opened) => location.replace(pageOf(opened)),
      (e) => setProblem(why(e)),
    );
  };
  const id = trip?.id;
  useEffect(() => {
    if (id) open(id);
    else lookAgain().then(() => setLooked(true));
  }, [id]);
  if (!trip && looked) return <Step title={t("There is no trip at this address")} onBack={onBack} children={null} />;
  if (!trip || !problem) return <p className="status">{t("Loading…")}</p>;
  return (
    <Step title={nameOf(trip)} onBack={onBack}>
      <Wrong text={problem} />
      <button type="button" className="btn primary big" onClick={() => open(trip.id)}>
        {t("Try again")}
      </button>
    </Step>
  );
}

/** #join/<id>: the host becomes one of the trip's people, an owner. name: what they are called in their other trips.
 *  onActive: an archived trip was made active again; loads the list. */
export function JoinTrip({
  trip,
  name: known = "",
  onActive,
  onBack,
}: {
  trip: HomeItem;
  name?: string;
  onActive: () => Promise<void>;
  onBack: () => void;
}) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const signIn = useWork();
  const [name, setName] = useState(known);
  const [joined, setJoined] = useState(false);
  const link = useRef<string | null>(null); // kept, so that trying again uses the same invitation
  const title = nameOf(trip);
  const open = () => location.replace(pageOf(trip));

  const join = () =>
    run(async () => {
      const isIn = async () => (await myTrips())?.some((x) => x.id === trip.id && !x.visiting);
      if (!link.current || !(await isIn())) {
        link.current ||= (
          await sure(hostKeys, () =>
            call<{ join: string }>("POST", `/api/trips/${trip.id}/join-link`, { name, lang: lang() }),
          ).catch((e) => {
            throw e.code === "exists"
              ? new Problem("said", tt("Someone in this trip has this name already. Is it you? Then sign in below."))
              : e;
          })
        ).join;
        await joinHere(link.current);
      }
      noteVisit(trip.id, false);
      if (trip.slug) remember(trip.id, trip.slug, trip.name);
      setJoined(true);
    });
  const withPasskey = async () => {
    const to = await signIn.run(async () => {
      const found = await passkeySignIn().catch((e) => {
        throw e.code === "old_passkey"
          ? new Problem(
              "said",
              tt("This passkey isn’t used here any more. Try another one, or ask for a new invitation."),
            )
          : e;
      });
      if (found.host)
        throw new Problem("said", tt("That was your passkey for the whole site. Choose the one for this trip."));
      noteVisit(found.id!, false);
      return found;
    });
    if (to) location.assign(pageOf(to));
  };

  const later = () => {
    notNow(trip.id);
    open();
  };
  if (joined)
    return (
      <Step title={t("You’re in “{title}”", { title })} onBack={open}>
        <p className="lead">{t("One last step: make your key to it.")}</p>
        <PasskeyCard need="create" tripId={trip.id} onDone={open} later={later} />
      </Step>
    );
  if (trip.status === "archived")
    return (
      <Step title={t("Join “{title}”", { title })} onBack={onBack}>
        <p className="lead">{t("This trip is archived, so nobody can join it. Make it active again first.")}</p>
        <Wrong text={problem} />
        <button
          type="button"
          className="btn primary big"
          disabled={busy}
          onClick={() => run(() => site.setStatus(trip.id, "active").then(onActive))}
        >
          {t("Make it active again")}
        </button>
      </Step>
    );
  return (
    <Step
      title={t("Join “{title}”", { title })}
      lead={t("You become one of its owners. The others see your name among the people of the trip.")}
      onBack={onBack}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        <label>
          {t("Your name")}
          <input
            id="joinname"
            value={name}
            maxLength={40}
            required
            autoComplete="given-name"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <Wrong text={problem} />
        <button className="btn primary big" disabled={busy || !name.trim()}>
          {t("Join the trip")}
        </button>
      </form>
      <section className="otherway">
        <h2>{t("Are you in it on another device?")}</h2>
        <p>{t("Then sign in as yourself, with the passkey you made for this trip or with a code.")}</p>
        <Wrong text={signIn.problem} />
        <div className="row">
          <button type="button" className="btn" disabled={signIn.busy} onClick={withPasskey}>
            {t("Sign in with my passkey")}
          </button>
          <a className="btn" href="/#join">
            {t("I have a code")}
          </a>
        </div>
      </section>
    </Step>
  );
}
