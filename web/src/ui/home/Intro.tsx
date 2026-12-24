// For someone who is in no trip here: what this is, how to get in, and answers to first questions. The words are in
// lib/home.js. The Worker writes the same ones into the page (worker/home-page.js), with the same marks as here.
import type { ReactNode } from "react";
import { BRAND } from "../../../../lib/brand.js";
import { HOME } from "../../../../lib/home.js";
import { useT } from "../../i18n";
import { Icon } from "../icons";
import { Tripo } from "../Tripo";

/** One for each of HOME.features, in their order. */
const ICONS = ["people", "map", "lock", "bag", "undo", "spark"] as const;

/** children: how to get in. Without it that place stays empty, while it isn't known yet whether this device has trips. */
export function Intro({ children }: { children?: ReactNode }) {
  const t = useT();
  const say = (text: string) => t(text, { app: BRAND.name });
  return (
    <>
      <div className="hero">
        <div className="intro">
          <Tripo big />
          <h1>{say(HOME.title)}</h1>
          <p className="lead">{say(HOME.lead)}</p>
        </div>
        {children || <div className="introwait" aria-busy="true" />}
      </div>
      <div className="shots">
        {HOME.shots.map(([name, shows]) => (
          <img key={name} src={`/shot-${name}.webp`} alt={say(shows)} width="480" height="1039" draggable={false} />
        ))}
      </div>
      <section className="features">
        <h2>{say(HOME.featuresTitle)}</h2>
        <ul>
          {HOME.features.map(([what, how], i) => (
            <li key={what}>
              <i aria-hidden="true">
                <Icon n={ICONS[i]} size={24} />
              </i>
              <h3>{say(what)}</h3>
              <p>{say(how)}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="questions">
        <h2>{say(HOME.questionsTitle)}</h2>
        {HOME.questions.map(([question, answer]) => (
          <details key={question}>
            <summary>
              <h3>{say(question)}</h3>
            </summary>
            <p>{say(answer)}</p>
          </details>
        ))}
      </section>
    </>
  );
}
