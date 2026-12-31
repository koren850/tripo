// A trip in numbers, as the server sends them to the admin.
import type { HomeItem } from "../useTrips";

/** What a trip says about itself (worker/trip/numbers.ts). owners: those with a passkey; waiting: there is none, but an
 *  invitation for one. here: how many people
 *  used it in the last seven days; changes, refused: in the same time. at: when it was asked. failed: it didn't answer then, and
 *  what else is here is older, or missing. */
export type Numbers = Pick<HomeItem, "city" | "start" | "end" | "color" | "preset" | "local"> & {
  people: number;
  assistants: number;
  owners: number;
  waiting: boolean;
  devices: number;
  here?: number; // (missing in an answer from before there was this number)
  active_at: number | null;
  changed_at: number | null;
  changes: number;
  refused: number;
  outside?: number; // people who can't get in, and places deleted lately by someone who deleted many (as with `here`)
  deleted?: number;
  places: number;
  photos: number;
  bytes: number;
  limit: number;
  importing: boolean;
  at: number;
  failed?: boolean;
};
/** Of a trip that never answered nothing is known. */
export type MaybeNumbers = Partial<Numbers> & { at: number; failed?: boolean };
/** Whether there is anything to show. */
export const isKnown = (numbers?: MaybeNumbers): numbers is Numbers => numbers?.places !== undefined;
