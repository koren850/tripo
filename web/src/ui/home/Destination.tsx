// "Where to?": search for a town, region or country and choose one of the answers. The search service is asked only when
// the person says so (web/src/lib/geocode.ts): with Enter, the button, or the row under the field that says so in words.
import { useEffect, useId, useRef, useState } from "react";
import { GeocodeError, search, type Found } from "../../lib/geocode";
import { tk, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { focusLost } from "../people/focus";
import { Wrong } from "../people/ui";

const WHY: Record<GeocodeError["code"], string> = {
  offline: tk("Searching needs a connection."),
  busy: tk("The search service is busy. Try again in a moment."),
  failed: tk("The search didn’t answer. Try again."),
};
/** Search for a town or region. onType: the field is one of a larger form (Settings → Name and dates), which keeps what is
 *  typed in it. It then shows its label, and Enter searches instead of sending that form. */
export function Destination({
  label,
  start = "",
  autoFocus,
  onType,
  onPick,
}: {
  label: string;
  start?: string;
  autoFocus?: boolean;
  onType?: (words: string) => void;
  onPick: (place: Found) => void;
}) {
  const t = useT();
  const id = useId();
  const [own, setOwn] = useState(start);
  const q = onType ? start : own;
  const [typed, setTyped] = useState(false); // since the last search or choice
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ q: string; list: Found[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);
  const go = async () => {
    const words = q.trim();
    const n = ++asked.current;
    if (words.length < 2) return;
    setTyped(false);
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
        setTyped(true); // the row that searches is there again
      }
    } finally {
      if (n === asked.current) setBusy(false);
    }
  };
  const list = useRef<HTMLUListElement>(null);
  // The row that was pressed is gone: the keyboard goes on at the first answer.
  useEffect(() => {
    if (found && focusLost()) list.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [found]);
  const ready = q.trim().length >= 2;
  const field = (
    <input
      id={id}
      className="destq"
      type="search"
      enterKeyHint="search"
      dir={onType && "auto"}
      value={q}
      autoFocus={autoFocus}
      autoComplete="off"
      maxLength={onType ? 60 : 100}
      placeholder={t("A town, region or country")}
      onChange={(e) => {
        asked.current++; // an answer that is still on its way is to other words
        setBusy(false);
        setFound(null);
        setProblem(null);
        setTyped(true);
        (onType || setOwn)(e.target.value);
      }}
      onKeyDown={(e) => {
        if (!onType || e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        go();
      }}
    />
  );
  const button = (
    <button
      type={onType ? "button" : "submit"}
      className={onType ? "btn" : "btn primary"}
      disabled={busy || !ready}
      aria-label={t("Search")}
      onClick={onType && go}
    >
      <Icon n="search" size={20} sw={2.2} />
    </button>
  );
  return (
    <div className="dest">
      <label htmlFor={id} className={onType ? undefined : "sr"}>
        {label}
      </label>
      {onType ? (
        <div className="destbar">
          {field}
          {button}
        </div>
      ) : (
        <form
          className="destbar"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
        >
          {field}
          {button}
        </form>
      )}
      {typed && ready && !busy && (
        <div className="destlist">
          <button type="button" className="destgo" onClick={go}>
            <Icon n="search" size={20} />
            <span>{t("Search for “{q}”", { q: q.trim() })}</span>
          </button>
        </div>
      )}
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
        <ul className="destlist" ref={list} aria-label={t("Search results")}>
          {found.list.map((x, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => {
                  setFound(null);
                  onPick(x);
                }}
              >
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
