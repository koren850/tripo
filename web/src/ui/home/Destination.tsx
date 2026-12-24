// "Where to?": search for a town, region or country and choose one of the answers. The search service is asked only when
// the person says so (web/src/lib/geocode.ts).
import { useId, useRef, useState } from "react";
import { GeocodeError, search, type Found } from "../../lib/geocode";
import { tk, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { Wrong } from "../people/ui";

const WHY: Record<GeocodeError["code"], string> = {
  offline: tk("Searching needs a connection."),
  busy: tk("The search service is busy. Try again in a moment."),
  failed: tk("The search didn’t answer. Try again."),
};
/** Search for a town or region. */
export function Destination({
  label,
  start = "",
  autoFocus,
  onPick,
}: {
  label: string;
  start?: string;
  autoFocus?: boolean;
  onPick: (place: Found) => void;
}) {
  const t = useT();
  const id = useId();
  const [q, setQ] = useState(start);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ q: string; list: Found[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);
  const go = async () => {
    const words = q.trim();
    const n = ++asked.current;
    if (words.length < 2) return;
    setBusy(true);
    setProblem(null);
    try {
      const list = await search(words);
      if (n !== asked.current) return;
      // Towns and countries before cafés that are called like them; otherwise as the service sorted them.
      setFound({ q: words, list: [...list.filter((x) => x.bounds), ...list.filter((x) => !x.bounds)].slice(0, 6) });
    } catch (e) {
      if (n === asked.current) {
        setFound(null);
        setProblem(WHY[e instanceof GeocodeError ? e.code : "failed"]);
      }
    } finally {
      if (n === asked.current) setBusy(false);
    }
  };
  return (
    <div className="dest">
      <form
        className="destbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <label htmlFor={id} className="sr">
          {label}
        </label>
        <input
          id={id}
          className="destq"
          type="search"
          enterKeyHint="search"
          value={q}
          autoFocus={autoFocus}
          autoComplete="off"
          maxLength={100}
          placeholder={t("A town, region or country")}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="btn primary" disabled={busy || q.trim().length < 2} aria-label={t("Search")}>
          <Icon n="search" size={20} sw={2.2} />
        </button>
      </form>
      <div role="status">
        {busy && <p className="status">{t("Searching…")}</p>}
        {!busy && found && !found.list.length && (
          <p className="status">
            {t("Nothing found for “{q}”. Check the spelling, or try a bigger place nearby.", { q: found.q })}
          </p>
        )}
        {!busy && !!found?.list.length && <p className="sr">{tn(found.list.length, "{n} result", "{n} results")}</p>}
      </div>
      <Wrong text={problem && t(problem)} />
      {!busy && !!found?.list.length && (
        <ul className="destlist" aria-label={t("Search results")}>
          {found.list.map((x, i) => (
            <li key={i}>
              <button type="button" onClick={() => onPick(x)}>
                <Icon n="pin" size={20} />
                <span>
                  <b>
                    <bdi>{x.name}</bdi>
                  </b>
                  {x.address && (
                    <small>
                      <bdi>{x.address}</bdi>
                    </small>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
