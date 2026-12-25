// "Meet here" pins, shared by the list and the meet screen. A pin's id is its person's id.
import type { Meet } from "../data/store";
import { nameOf } from "./roster";
import { TRIP } from "./trip";
import { locale, t } from "../i18n";
import { ago } from "./ago";

/** The pins that still count, newest first: not expired, and of someone who is in the trip. */
export const liveMeets = (m: Meet[]) =>
  m.filter((x) => x.until > Date.now() && nameOf(x.id) !== undefined).sort((a, b) => b.at - a.at);
/** How long ago it was shared, and until when it shows. Never a time alone: that would read as an appointment. */
export const sharedText = (m: Meet) => t("shared {when} · until {time}", { when: ago(m.at), time: hhmm(m.until) });
/** A time of day at the trip. */
export const hhmm = (ms: number) =>
  new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }).format(new Date(ms));
