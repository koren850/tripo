// The title of the browser's tab, for the pages without a trip.
import { useEffect } from "react";
import { BRAND } from "../../../../lib/brand.js";

/** The title of the browser's tab, while this is shown. */
export function useTabTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · ${BRAND.name}`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
