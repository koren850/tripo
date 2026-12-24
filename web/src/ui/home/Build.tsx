// Making a trip, from the last button of "New trip", "Copy" or "Bring in a trip" to its open map: the trip is made, this
// device joins it with its owner's invitation, the owner makes their passkey, and a file or a copy is filled in. Each step
// can be tried again without starting over, also when its answer got lost: the server knows the request (makingId), and
// this phone may be in the trip already.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ImportResult } from "../../../../lib/archive.js";
import { myTrips, remember } from "../../data/here";
import { whyArchive } from "../../data/archive";
import { useDraft } from "../../data/store";
import { tn, useT } from "../../i18n";
import { PasskeyCard } from "../people/Passkeys";
import { until } from "../people/ui";
import { LinkBox } from "../people";
import { Problem, why } from "../people/api";
import { copyNote, joinHere, madeIt, makingId, markNew, site, type CopyFrom, type Made } from "./api";

/** A trip that is about to be made. */
export type Plan = {
  trip: Parameters<typeof site.create>[0];
  /** Someone else will own it: the invitation is shown instead of being used here. */
  forOther?: boolean;
  /** What goes into the empty trip, once this person is its owner. */
  fill?: (tripId: string, onProgress: (p: { done: number; total: number }) => void) => Promise<ImportResult>;
  /** The trip it is a copy of. */
  copy?: CopyFrom;
};
type Step = "making" | "passkey" | "filling" | "link" | "done";

/** How far something is. */
export function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress className="progress" max={Math.max(1, total)} value={total ? done : undefined} aria-label={label} />;
}

/** Makes the trip of a plan, and shows each step. */
export function Build({
  plan,
  onBack,
  onHome,
  onMade,
}: {
  plan: Plan;
  onBack: () => void;
  onHome: () => void;
  onMade?: () => void;
}) {
  const t = useT();
  const made = useRef<Made | null>(null);
  const busy = useRef(false);
  const op = useRef("");
  const head = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>("making");
  const [problem, setProblem] = useState<string | null>(null);
  const [photos, setPhotos] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);
  const attempt = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setProblem(null);
    try {
      await work();
    } catch (e) {
      console.warn(e);
      setProblem(whyArchive(e) || why(e));
    } finally {
      busy.current = false;
    }
  }, []);
  const make = () =>
    attempt(async () => {
      let here = false;
      if (made.current) {
        // trying again after joining failed: perhaps only its answer got lost
        const mine = await myTrips();
        if (!mine) throw new Problem("offline");
        here = mine.some((x) => x.id === made.current!.id && x.status === "active");
      }
      if (!here)
        made.current = await site.create(plan.trip, (op.current ||= makingId(plan.trip))).catch((e) => {
          if (["trip_deleted", "exists"].includes(e.code)) {
            madeIt();
            op.current = "";
            made.current = null;
            throw new Problem("unavailable");
          } // that one is gone or taken: the next try makes another
          throw e;
        });
      const trip = made.current!;
      if (plan.copy) copyNote.set(trip.id, plan.copy);
      if (!plan.forOther && !here) await joinHere(trip.join);
      madeIt();
      onMade?.(); // what was typed is used up: the next new trip starts empty
      if (plan.forOther) {
        setStep("link");
        return;
      }
      remember(trip.id, trip.slug, plan.trip.name);
      markNew(trip.id);
      setStep("passkey");
    });
  // In place of the steps that led here: Back must not come to a form that would make the trip again.
  const go = () => {
    addEventListener("pageshow", (e) => {
      if (e.persisted) location.reload();
    }); // (a browser that kept this page as it was)
    location.replace(`/${made.current!.slug}/`);
  };
  const fill = () =>
    attempt(async () => {
      if (!plan.fill) {
        go();
        return;
      }
      setStep("filling");
      setResult(await plan.fill(made.current!.id, setPhotos));
      copyNote.drop(made.current!.id);
      setStep("done");
    });
  /** The passkey was refused, or its answer got lost: go on only if this device has an owner's rights by now. */
  const perhaps = async () => {
    if ((await myTrips())?.some((x) => x.id === made.current!.id && x.role === "owner")) fill();
  };
  useDraft(true); // a new version of the app waits: how far this is, that it is done, and an invitation for someone else, is only here
  useEffect(() => {
    make();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (step !== "filling" || problem) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [step, problem]);
  useEffect(() => {
    head.current?.focus();
  }, [step]); // the button that was pressed is gone: a screen reader goes on here

  const again = (work: () => void): ReactNode =>
    problem && (
      <>
        <p className="pwrong" role="alert">
          {problem}
        </p>
        {made.current && (
          <p>
            {step === "filling"
              ? t("The trip is there, but not everything has arrived. You can also go on later, from its page.")
              : t("The trip is made, but this phone isn’t signed in to it yet.")}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn primary" onClick={work}>
            {t("Try again")}
          </button>
          {!made.current ? (
            <button type="button" className="btn" onClick={onBack}>
              {t("Back")}
            </button>
          ) : step === "filling" ? (
            <button type="button" className="btn" onClick={go}>
              {t("Open the trip")}
            </button>
          ) : (
            <button type="button" className="btn" onClick={onHome}>
              {t("All your trips")}
            </button>
          )}
        </div>
      </>
    );
  if (step === "link")
    return (
      <section className="step">
        <h1 ref={head} tabIndex={-1}>
          {t("“{title}” is ready", { title: plan.trip.name })}
        </h1>
        <LinkBox
          title={t("Invitation for {name}", { name: plan.trip.owner })}
          link={made.current!.join}
          message={t("You’re the owner of the trip “{title}”. Open this link to start:", { title: plan.trip.name })}
          scan
          onDone={onHome}
        >
          <p>
            {t("Send it only to {name}, or let them scan it. It works once, until {when}.", {
              name: plan.trip.owner,
              when: until(made.current!.expires_at),
            })}
          </p>
        </LinkBox>
      </section>
    );
  if (step === "passkey")
    return (
      <section className="step">
        <h1 ref={head} tabIndex={-1}>
          {t("“{title}” is ready", { title: plan.trip.name })}
        </h1>
        <p className="lead">{t("One last step: make your key to it.")}</p>
        <PasskeyCard
          need="create"
          tripId={made.current!.id}
          onDone={fill}
          onUnsure={perhaps}
          later={plan.fill ? undefined : go}
        />
      </section>
    );
  if (step === "done" && result)
    return (
      <section className="step">
        <h1 ref={head} tabIndex={-1}>
          {result.alreadyImported ? t("This file is already here") : t("Everything is in")}
        </h1>
        <p className="lead">
          {tn(result.places, "{n} place", "{n} places")} · {tn(Math.ceil(result.media / 2), "{n} photo", "{n} photos")}
        </p>
        {result.people > 1 && (
          <p>{t("The others came along without a way in. Invite each of them under Settings → People.")}</p>
        )}
        <button type="button" className="btn primary big" onClick={go}>
          {t("Open the trip")}
        </button>
      </section>
    );
  return (
    <section className="step" aria-busy={!problem}>
      <h1 ref={head} tabIndex={-1}>
        {step === "filling"
          ? t("Filling “{title}”…", { title: plan.trip.name })
          : t("Making “{title}”…", { title: plan.trip.name })}
      </h1>
      {!problem && step === "filling" && (
        <>
          <p role="status">{photos.total ? t("Photos: {done} of {total}", photos) : t("Places…")}</p>
          <Bar {...photos} label={t("Photos")} />
          <p className="small">{t("Keep this page open until it is done.")}</p>
        </>
      )}
      {!problem && step === "making" && <Bar done={0} total={0} label={t("Loading…")} />}
      {again(step === "filling" ? fill : make)}
    </section>
  );
}
