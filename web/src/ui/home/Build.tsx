// Making a trip, from the last button of "New trip", "Copy" or "Import a trip" to its open map: the trip is made, this
// device joins it with its owner's invitation, the owner makes their passkey, and a file or a copy is filled in. Each step
// can be tried again without starting over, also when its answer got lost: the server knows the request (makingId), and
// this phone may be in the trip already.
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ImportResult } from "../../../../lib/archive.ts";
import { myTrips, remember } from "../../data/here";
import { whyArchive } from "../../data/archive";
import { useDraft } from "../../data/store";
import { tn, useT } from "../../i18n";
import { PasskeyCard, notNow } from "../people/Passkeys";
import { Wrong, until, withNames } from "../people/ui";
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
/** Where it is: making the trip, the owner's passkey, bringing in what goes into it, the invitation for someone else,
 *  done. */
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
  const made = useRef<Made | null>(null); // the trip, once the server has made it
  const busy = useRef(false); // a step is running: a second press does nothing
  const op = useRef(""); // the id of the request (makingId)
  const head = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>("making");
  const [problem, setProblem] = useState<string | null>(null);
  const [photos, setPhotos] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);
  /** Do a step; what goes wrong is shown, with "Try again". */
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
            // that one is gone or taken: the next try makes another
            madeIt();
            op.current = "";
            made.current = null;
            throw new Problem("unavailable");
          }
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
      if (e.persisted) location.reload(); // (a browser that kept this page as it was)
    });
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
  // A new version of the app waits: how far this is, that it is done, and an invitation for someone else, is only here.
  useDraft(true);
  useEffect(() => {
    make();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (step !== "filling" || problem) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [step, problem]);
  // Back from "is ready": the steps that led here are used up, so it goes to the trips. (Not while a file still has to be
  // brought in: only this page has it.)
  useEffect(() => {
    if (step !== "passkey" || plan.fill) return;
    const leave = () => location.hash !== "#new" && onHome(); // (that is another new trip)
    addEventListener("hashchange", leave);
    return () => removeEventListener("hashchange", leave);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    head.current?.focus();
  }, [step]); // the button that was pressed is gone: a screen reader goes on here

  const title = plan.trip.name;
  if (step === "link")
    return (
      <Screen heading={head} title={t("“{title}” is ready", { title })}>
        <LinkBox
          title={withNames(t("Invitation for {name}"), { name: plan.trip.owner })}
          level="h2"
          link={made.current!.join}
          message={t("You’re the owner of the trip “{title}”. Open this link to start:", { title })}
          scan
          onDone={onHome}
        >
          <p>
            {withNames(
              t("Send it only to {name}, or let them scan it. It works once, until {when}.", {
                when: until(made.current!.expires_at),
              }),
              { name: plan.trip.owner },
            )}
          </p>
        </LinkBox>
      </Screen>
    );
  if (step === "passkey")
    return (
      <Screen heading={head} title={t("“{title}” is ready", { title })}>
        <p className="lead">{t("One last step: make your key to it.")}</p>
        <PasskeyCard
          need="create"
          tripId={made.current!.id}
          onDone={fill}
          onUnsure={perhaps}
          later={
            plan.fill
              ? undefined
              : () => {
                  notNow(made.current!.id);
                  go();
                }
          }
          first
        />
      </Screen>
    );
  if (step === "done" && result)
    return (
      <Screen heading={head} title={result.alreadyImported ? t("This file is already here") : t("Everything is in")}>
        <p className="lead">
          {tn(result.places, "{n} place", "{n} places")} · {tn(Math.ceil(result.media / 2), "{n} photo", "{n} photos")}
        </p>
        {result.people > 1 && (
          <p>{t("The others came along without a way in. Invite each of them under Settings → People.")}</p>
        )}
        <button type="button" className="btn primary big" onClick={go}>
          {t("Open the trip")}
        </button>
      </Screen>
    );
  const filling = step === "filling";
  /** Beside "Try again": where else to go from here. */
  const wayOut = () => {
    if (!made.current) return { label: t("Back"), to: onBack };
    return filling ? { label: t("Open the trip"), to: go } : { label: t("Your trips"), to: onHome };
  };
  return (
    <Screen
      heading={head}
      title={filling ? t("Filling “{title}”…", { title }) : t("Making “{title}”…", { title })}
      busy={!problem}
    >
      {!problem && filling && (
        <>
          <p role="status">{photos.total ? t("Photos: {done} of {total}", photos) : t("Places…")}</p>
          <Bar {...photos} label={t("Photos")} />
          <p className="small">{t("Keep this page open until it is done.")}</p>
        </>
      )}
      {!problem && step === "making" && <Bar done={0} total={0} label={t("Loading…")} />}
      {problem && (
        <>
          <Wrong text={problem} />
          {made.current && (
            <p>
              {filling
                ? t("The trip is there, but not everything has arrived. You can also go on later, from its page.")
                : t("The trip is made, but this device isn’t signed in to it yet.")}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn primary" onClick={filling ? fill : make}>
              {t("Try again")}
            </button>
            <button type="button" className="btn" onClick={wayOut().to}>
              {wayOut().label}
            </button>
          </div>
        </>
      )}
    </Screen>
  );
}

/** The frame of every step here. heading: takes the focus when the step changes. */
function Screen({
  heading,
  title,
  busy,
  children,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  title: string;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="step" aria-busy={busy}>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </section>
  );
}
