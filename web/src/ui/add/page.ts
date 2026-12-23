// The import is a second page of "New place". The file being looked at stays while the form is open, so going back to the
// form and in again finds the ticks and categories as they were.
import { create } from "zustand";
import type { Parsed } from "../../lib/importers";
import type { Cat, Row } from "./plan";

export type Open = Parsed & { file: string; rows: Row[]; count: Map<string, number> };
export const usePage = create<{ importing: boolean; open: Open | null; cats: Record<string, Cat> }>(() => ({ importing: false, open: null, cats: {} }));
export const turnTo = (importing: boolean) => { usePage.setState({ importing }); document.getElementById("scroll")?.scrollTo(0, 0); };
export const closePage = () => usePage.setState({ importing: false, open: null, cats: {} });
