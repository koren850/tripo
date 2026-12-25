// What every part of the admin's page gets (Admin.tsx).
import type { ReactNode } from "react";
import type { Act } from "../TripActions";
import type { HomeItem } from "../useTrips";
import type { Overview } from "./api";
import type { MaybeNumbers } from "./numbers";

/** trips: every trip of the site, also the deleted ones. problem: why the list can't be shown. opening: the trip that is
 *  being opened. onOpen: opens one the admin isn't in; `at` is the screen in it, such as "#people". */
export type AdminProps = {
  trips: HomeItem[];
  problem: ReactNode;
  overview: Overview;
  numbersOf: (id: string) => MaybeNumbers | undefined;
  opening: string | null;
  onOpen: (trip: HomeItem, at?: string) => void;
  onMore: (id: string) => void;
  act: Act;
};
