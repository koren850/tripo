// The rows of the history: loaded a page at a time, and kept up to date while the screen is open.
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchActivity, type Entry } from "../../data/sync";
import { useApp } from "../../data/store";
import { t as tt } from "../../i18n";

const PAGE = 100;

/** What to show: of one person (who), of one place or the brief (doc), or of one kind and with these words (q). */
type Filters = { who: string; doc: string | null; kind: string; q: string };

/** rows: null while the first page loads. more: there are older ones. load: the newest page again, or with `before` the
 *  page before that row. */
export function useActivity({ who, doc, kind, q }: Filters) {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastSync = useApp((s) => s.lastSync);
  const tick = useApp((s) => s.peopleTick);
  const newest = useRef(0);
  const older = useRef(0); // the last question of each kind: new rows that arrive don't undo a press of "Older"

  // First page: replace on filter change, merge new entries on live updates (keeps pages loaded with "Older").
  const load = useCallback(
    async (before?: number) => {
      const last = before ? older : newest;
      const mine = ++last.current;
      try {
        const page = await fetchActivity({
          limit: PAGE,
          who,
          doc: doc || undefined,
          before,
          imports: doc ? 1 : undefined,
          kind: doc ? undefined : kind || undefined,
          q: doc ? undefined : q || undefined,
        });
        if (mine !== last.current) return; // a newer request superseded this one
        setError(null);
        if (before) {
          setMore(page.length === PAGE);
          setRows((old) => [...(old || []), ...page]);
        } else
          setRows((old) => {
            if (!old) {
              setMore(page.length === PAGE);
              return page;
            }
            const top = old[0]?.id ?? 0;
            const fresh = page.filter((entry) => entry.id > top);
            if (fresh.length === PAGE) {
              // so many at once: some between them and the old ones are missing, so from the top again
              older.current++;
              setMore(true);
              return page;
            }
            return fresh.length ? [...fresh, ...old] : old;
          });
      } catch {
        if (mine === last.current)
          setError(navigator.onLine ? tt("Couldn’t load the history.") : tt("The history needs a connection."));
      }
    },
    [who, doc, kind, q],
  );
  useEffect(() => {
    older.current++;
    setRows(null);
    load();
  }, [load]);
  // Live: refresh a moment after changes arrive (debounced, so a burst of changes is one request).
  useEffect(() => {
    if (!lastSync) return;
    const timer = setTimeout(() => load(), 700);
    return () => clearTimeout(timer);
  }, [lastSync, tick, load]);
  return { rows, more, error, load };
}
