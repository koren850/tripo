// What the star (place.must) is called: the group's pick, one for everybody, beside the heart that each has of their own.
// Alone on a trip there is no group, and no heart either. (In a component: also useRoster, so that it is drawn again.)
import { t } from "../i18n";
import { roster } from "./roster";

const alone = () => roster().length < 2;
/** On one place: "Group pick". */
export const pickName = () => (alone() ? t("My pick") : t("Group pick"));
/** All of them: "Group picks". */
export const picksName = () => (alone() ? t("My picks") : t("Group picks"));
