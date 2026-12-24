// For someone who is in no trip here: what this is, how to get in, and answers to first questions. The words are in
// lib/home.js. The Worker writes the same ones into the page (worker/home-page.js), with the same marks as here.
import type { ReactNode } from "react";
import { BRAND } from "../../../../lib/brand.js";
import { HOME } from "../../../../lib/home.js";
import { useT } from "../../i18n";

/** children: how to get in. Without it that place stays empty, while it isn't known yet whether this device has trips. */
export function Intro({ children }: { children?: ReactNode }) {
  const t = useT();
  const say = (text: string) => t(text, { app: BRAND.name });
  return (
    <>
      <div className="intro">
        <h1>{say(HOME.title)}</h1>
        <p className="lead">{say(HOME.lead)}</p>
      </div>
      {children || <div className="introwait" aria-busy="true" />}
      <section className="features">
        <h2>{say(HOME.featuresTitle)}</h2>
        <ul>
          {HOME.features.map(([what, how]) => (
            <li key={what}>
              <h3>{say(what)}</h3>
              <p>{say(how)}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="questions">
        <h2>{say(HOME.questionsTitle)}</h2>
        {HOME.questions.map(([question, answer]) => (
          <div key={question}>
            <h3>{say(question)}</h3>
            <p>{say(answer)}</p>
          </div>
        ))}
      </section>
    </>
  );
}
