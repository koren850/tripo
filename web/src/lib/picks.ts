// What the star (place.must) is called: what someone recommends to the whole group, one star for everybody, beside the heart that
// each has of their own.
// Alone on a trip there is no group, and no heart either. (In a component: also useRoster, so that it is drawn again.)
import { t } from "../i18n";
import { roster } from "./roster";

const alone = () => roster().length < 2;
/** On one place: "Recommend to the group". */
export const pickName = () => (alone() ? t("My pick") : t("Recommend to the group"));
/** All of them, and what a place with the star says to who can't change it: "Recommended". */
export const picksName = () => (alone() ? t("My picks") : t("Recommended"));
/** The button for where one has been (place.done). */
export const beenName = () => (alone() ? t("I’ve been here") : t("We’ve been here"));
