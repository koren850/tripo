// Making a trip, from the last button of "New trip", "Copy" or "Bring in a trip" to its open map: the trip is made, this
// device joins it with its owner's invitation, the owner makes their passkey, and a file or a copy is filled in. Each step
// can be tried again without starting over.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ImportResult } from "../../../../lib/archive.js";
import { remember } from "../../data/here";
import { whyArchive } from "../../data/archive";
import { tn, useT } from "../../i18n";
import { PasskeyCard } from "../people/Passkeys";
import { until } from "../people/ui";
import { LinkBox } from "../people";
import { why } from "../people/api";
import { joinHere, markNew, site, type Made } from "./api";

export type Plan = {
  trip: Parameters<typeof site.create>[0];
  /** Someone else will own it: the invitation is shown instead of being used here. */
  forOther?: boolean;
  /** What goes into the empty trip, once this person is its owner. */
  fill?: (tripId: string, onProgress: (p: { done: number; total: number }) => void) => Promise<ImportResult>;
};
type Step = "making" | "passkey" | "filling" | "link" | "done";

export function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress className="bar" max={Math.max(1, total)} value={total ? done : undefined} aria-label={label} />;
}

export function Build({ plan, onBack, onHome, onMade }: { plan: Plan; onBack: () => void; onHome: () => void; onMade?: () => void }) {
  const t = useT(), made = useRef<Made | null>(null), busy = useRef(false);
  const [step, setStep] = useState<Step>("making"), [problem, setProblem] = useState<string | null>(null), [photos, setPhotos] = useState({ done: 0, total: 0 }), [result, setResult] = useState<ImportResult | null>(null);
  const attempt = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true; setProblem(null);
    try { await work(); } catch (e) { console.warn(e); setProblem(whyArchive(e) || why(e)); } finally { busy.current = false; }
  }, []);
  const make = () => attempt(async () => {
    const trip = (made.current ||= await site.create(plan.trip)); // once: trying again only joins
    onMade?.(); // what was typed is used up: the next new trip starts empty
    if (plan.forOther) { setStep("link"); return; }
    await joinHere(trip.join);
    remember(trip.id, trip.slug, plan.trip.name);
    markNew(trip.id);
    setStep("passkey");
  });
  const go = () => { location.assign(`/${made.current!.slug}/`); };
  const fill = () => attempt(async () => {
    if (!plan.fill) { go(); return; }
    setStep("filling");
    setResult(await plan.fill(made.current!.id, setPhotos));
    setStep("done");
  });
  useEffect(() => { make(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (step !== "filling") return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [step]);

  const again = (work: () => void): ReactNode => problem && <><p className="pwrong" role="alert">{problem}</p><div className="row"><button type="button" className="btn primary" onClick={work}>{t("Try again")}</button>{!made.current && <button type="button" className="btn" onClick={onBack}>{t("Back")}</button>}</div></>;
  if (step === "link") return (
    <section className="step">
      <h1 tabIndex={-1}>{t("“{title}” is ready", { title: plan.trip.name })}</h1>
      <LinkBox title={t("Invitation for {name}", { name: plan.trip.owner })} link={made.current!.join} message={t("You’re the owner of the trip “{title}”. Open this link to start:", { title: plan.trip.name })} scan onDone={onHome}>
        <p>{t("Send it only to {name}, or let them scan it. It works once, until {when}.", { name: plan.trip.owner, when: until(made.current!.expires_at) })}</p>
      </LinkBox>
    </section>
  );
  if (step === "passkey") return (
    <section className="step">
      <h1 tabIndex={-1}>{t("“{title}” is ready", { title: plan.trip.name })}</h1>
      <p className="lead">{t("One last step: make your key to it.")}</p>
      <PasskeyCard need="create" tripId={made.current!.id} onDone={fill} later={plan.fill ? undefined : go} />
    </section>
  );
  if (step === "done" && result) return (
    <section className="step">
      <h1 tabIndex={-1}>{result.alreadyImported ? t("This file is already here") : t("Everything is in")}</h1>
      <p className="lead">{tn(result.places, "{n} place", "{n} places")} · {tn(Math.ceil(result.media / 2), "{n} photo", "{n} photos")}</p>
      {result.people > 1 && <p>{t("The others came along without a way in. Invite each of them under Settings → People.")}</p>}
      <button type="button" className="btn primary big" onClick={go}>{t("Open the trip")}</button>
    </section>
  );
  return (
    <section className="step" aria-busy={!problem}>
      <h1 tabIndex={-1}>{step === "filling" ? t("Filling “{title}”…", { title: plan.trip.name }) : t("Making “{title}”…", { title: plan.trip.name })}</h1>
      {!problem && step === "filling" && <><p role="status">{photos.total ? t("Photos: {done} of {total}", photos) : t("Places…")}</p><Bar {...photos} label={t("Photos")} /><p className="small">{t("Keep this page open until it is done.")}</p></>}
      {!problem && step === "making" && <Bar done={0} total={0} label={t("Loading…")} />}
      {again(step === "filling" ? fill : make)}
    </section>
  );
}
