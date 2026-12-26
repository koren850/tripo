// The site's log: who signed in as the admin and what was done with the trips, to search and to look through. What people
// do inside a trip is in that trip's history.
import { useCallback, useEffect, useRef, useState } from "react";
import { tk, useT } from "../../../i18n";
import { useOnline } from "../../bits";
import { why } from "../../people/api";
import { focusBack } from "../../people/focus";
import { nameOf } from "../cards";
import { adminApi, type LogKind, type LogRow } from "./api";
import { Failed, LogLines, useRested } from "./parts";
import type { AdminProps } from "./props";

const KINDS: Record<LogKind, string> = { "": tk("Everything"), access: tk("Access"), trips: tk("Trips") };

export function LogPart({ trips }: AdminProps) {
  const t = useT();
  const [kind, setKind] = useState<LogKind>("");
  const [typed, setTyped] = useState("");
  const q = useRested(typed.trim());
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef<LogRow[]>([]); // what the last question was to continue
  const asked = useRef(0); // the number of the last question: an older answer that comes late is not used
  const load = useCallback(
    async (after: LogRow[] = []) => {
      const mine = ++asked.current;
      last.current = after;
      setBusy(true);
      try {
        const got = await adminApi.log({ kind, q, before: after[after.length - 1]?.id });
        if (mine !== asked.current) return;
        setRows([...after, ...got.log]);
        setMore(got.more);
        setFailed(null);
        const first = got.log[0];
        if (after.length && first) requestAnimationFrame(() => focusBack(`log-${first.id}`));
      } catch (e) {
        if (mine !== asked.current) return;
        setFailed(why(e));
        if (!after.length) setRows(null); // they were for another question
      } finally {
        if (mine === asked.current) setBusy(false);
      }
    },
    [kind, q],
  );
  useEffect(() => {
    load();
  }, [load]);
  useOnline(() => {
    if (failed) load(last.current);
  });
  const byId = new Map(trips.map((trip) => [trip.id, nameOf(trip) || trip.slug || ""]));
  return (
    <section className="adminpart">
      <h2>{t("Log")}</h2>
      <p className="small">
        {t("Who signed in as the admin, and what was done with the trips. What people do in a trip is in its history.")}
      </p>
      <div className="findrow">
        <input
          type="search"
          className="asearch"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={t("Trip or name…")}
          aria-label={t("Search the log")}
        />
      </div>
      <div className="seg adminseg" role="group" aria-label={t("What to show")}>
        {(Object.keys(KINDS) as LogKind[]).map((one) => (
          <button key={one} type="button" aria-pressed={kind === one} onClick={() => setKind(one)}>
            {t(KINDS[one])}
          </button>
        ))}
      </div>
      {failed && <Failed text={failed} onAgain={() => load(last.current)} />}
      {!rows && !failed && <p className="allwell">{t("Loading…")}</p>}
      {rows?.length === 0 && (
        <p className="allwell" role="status">
          {q || kind ? t("Nothing in the log fits.") : t("Nothing happened yet.")}
        </p>
      )}
      {!!rows?.length && (
        <div className="pblock" aria-busy={busy}>
          <LogLines rows={rows} nameOf={(id) => byId.get(id)} />
        </div>
      )}
      {more && rows && (
        <button type="button" className="btn" disabled={busy} onClick={() => load(rows)}>
          {t("Older")}
        </button>
      )}
    </section>
  );
}
