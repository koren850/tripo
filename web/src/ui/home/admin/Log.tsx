// The log: what people do in all trips, what was done with the trips, and who signed in as the admin, in one list to search
// and to look through. What a change was, and the way to undo it, is in the history of the trip: its name leads there.
import { useCallback, useEffect, useRef, useState } from "react";
import { tk, tn, useT } from "../../../i18n";
import { useOnline } from "../../bits";
import { why } from "../../people/api";
import { focusBack } from "../../people/focus";
import { adminApi, type Line, type LogKind } from "./api";
import { Failed, LogLines, lineId, useRested } from "./parts";
import type { AdminProps } from "./props";

const KINDS: Record<LogKind, string> = { "": tk("Everything"), trips: tk("In the trips"), access: tk("Access") };

export function LogPart({ trips, opening, onOpen }: AdminProps) {
  const t = useT();
  const [kind, setKind] = useState<LogKind>("");
  const [typed, setTyped] = useState("");
  const q = useRested(typed.trim());
  const [rows, setRows] = useState<Line[] | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [missing, setMissing] = useState({ silent: 0, left: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef<[Line[], string | null]>([[], null]); // what the last question was to continue
  const asked = useRef(0); // the number of the last question: an older answer that comes late is not used
  const load = useCallback(
    async (after: Line[] = [], before: string | null = null) => {
      const mine = ++asked.current;
      last.current = [after, before];
      setBusy(true);
      try {
        const got = await adminApi.activity({ kind, q, before });
        if (mine !== asked.current) return;
        setRows([...after, ...got.rows]);
        setMore(got.more);
        setMissing(got);
        setFailed(null);
        const first = got.rows[0];
        if (after.length && first) requestAnimationFrame(() => focusBack(lineId(first)));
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
    if (failed) load(...last.current);
  });
  return (
    <section className="adminpart">
      <h2>{t("Log")}</h2>
      <p className="small">
        {t(
          "What people do in the trips, and what the admin did. Press a trip’s name for its history: there you can undo.",
        )}
      </p>
      <div className="findrow">
        <input
          type="search"
          className="asearch"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={t("Trip, person or place…")}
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
      {failed && <Failed text={failed} onAgain={() => load(...last.current)} />}
      {!rows && !failed && <p className="allwell">{t("Loading…")}</p>}
      {rows && missing.silent > 0 && (
        <p className="small">
          {tn(
            missing.silent,
            "{n} trip didn’t answer and is missing here.",
            "{n} trips didn’t answer and are missing here.",
          )}
        </p>
      )}
      {rows && missing.left > 0 && (
        <p className="small">{t("This shows the trips that were used last. Others: open the trip’s page.")}</p>
      )}
      {rows?.length === 0 && (
        <p className="allwell" role="status">
          {q || kind ? t("Nothing in the log fits.") : t("Nothing happened yet.")}
        </p>
      )}
      {!!rows?.length && (
        <div className="pblock" aria-busy={busy}>
          <LogLines rows={rows} trips={trips} opening={opening} onOpen={onOpen} />
        </div>
      )}
      {more && rows && (
        <button type="button" className="btn" disabled={busy} onClick={() => load(rows, more)}>
          {t("Older")}
        </button>
      )}
    </section>
  );
}
