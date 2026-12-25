// The import is a page of the owner's settings, and for the others who may edit a second page of the trip info. The file being
// looked at stays while those are open, so going back and in again finds the ticks and categories as they were.
import { create } from "zustand";
import type { Parsed } from "../../lib/importers";
import type { Cat, Row } from "./plan";

/** The file that is open, and how many places each group in it has. */
export type Open = Parsed & { file: string; rows: Row[]; count: Map<string, number> };
/** The import page: whether it is open, its file, and the category chosen for each group. */
export const usePage = create<{ importing: boolean; open: Open | null; cats: Record<string, Cat> }>(() => ({
  importing: false,
  open: null,
  cats: {},
}));
/** Open or leave the import page of the trip info. */
export const turnTo = (importing: boolean) => {
  usePage.setState({ importing });
  document.getElementById("scroll")?.scrollTo(0, 0);
};
/** Forget the file. */
export const closePage = () => usePage.setState({ importing: false, open: null, cats: {} });
