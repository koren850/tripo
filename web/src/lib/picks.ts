// What the star (place.must) is called: a must-do for the whole group, one star for everybody, beside the heart that each has of their own.
// Alone on a trip there is no group, and no heart either. (In a component: also useRoster, so that it is drawn again.)
import { t } from "../i18n";
import { roster } from "./roster";

const alone = () => roster().length < 2;
/** On one place: "Must-do for everyone". */
export const pickName = () => (alone() ? t("My pick") : t("Must-do for everyone"));
/** All of them: "Must-dos". */
export const picksName = () => (alone() ? t("My picks") : t("Must-dos"));
/** The button for where one has been (place.done). */
export const beenName = () => (alone() ? t("I’ve been here") : t("We’ve been here"));
