// Small pieces the screens of this folder share: running an action, lists, dates, the names of roles, choices. The boxes that
// ask (ConfirmBox.tsx) and that show a link once (LinkBox.tsx) have files of their own, and can be had from here too.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { holdDraft } from "../../lib/editing";
import { useApp } from "../../data/store";
import { locale, t as tt, tk, tn } from "../../i18n";
import { why, type Role } from "./api";
import { focusLost } from "./focus";

export { ConfirmBox } from "./ConfirmBox";
export { LinkBox, OnceTitle, Qr, copy } from "./LinkBox";

/** Run what a button does: one at a time, with what went wrong in words. `run` gives the result, or null if it failed.
 *  Buttons are greyed out while it is busy, and a browser takes the focus off them: afterwards it comes back. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pressed = useRef<Element | null>(null); // what had the focus when the work began
  useEffect(() => {
    if (busy) return;
    const button = pressed.current;
    pressed.current = null;
    if (button instanceof HTMLElement && button.isConnected && focusLost()) button.focus({ preventScroll: true });
  }, [busy]);
  const run = useCallback(async <T,>(work: () => Promise<T>, done?: string): Promise<T | null> => {
    pressed.current = document.activeElement;
    setBusy(true);
    setProblem(null);
    const release = holdDraft(); // a new version of the app must not break this off (an import takes minutes)
    try {
      const r = await work();
      if (done) useApp.getState().toast(done);
      return r;
    } catch (e) {
      // dismissed: they closed the passkey question themselves
      if ((e as { code?: string })?.code !== "dismissed") setProblem(why(e));
      return null;
    } finally {
      setBusy(false);
      release();
      useApp.setState({}); // tells who waits for it (sw-register.ts)
    }
  }, []);
  return { busy, problem, run };
}

/** A list from the server. Answers may arrive out of order: an older one never replaces a newer one. `asked()` is the number
 *  of the last request, `got` that of the list shown, so `got > number` means: asked for after `number = asked()`. */
export function useList<T>(get: () => Promise<T>) {
  const last = useRef(0);
  const [{ list, got }, setShown] = useState<{ list: T | null; got: number }>({ list: null, got: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => {
    const number = ++last.current;
    try {
      const answer = await get();
      setShown((current) => (number > current.got ? { list: answer, got: number } : current));
      setFailed(null);
    } catch (e) {
      setFailed(why(e));
    }
  }, [get]);
  return { list, got, failed, load, asked: useCallback(() => last.current, []) };
}

/** What went wrong, read out by a screen reader. id: for the field it is about (aria-describedby). */
export const Wrong = ({ text, id }: { text: string | null; id?: string }) =>
  text ? (
    <p className="pwrong" role="alert" id={id}>
      {text}
    </p>
  ) : null;

/** A text with names, addresses or sizes in it, each kept in its own direction: an English name in a Hebrew sentence would
 *  otherwise take the full stop with it. Use: withNames(t("Invitation for {name}"), { name }). */
export const withNames = (text: string, values: Record<string, ReactNode>) =>
  text.split(/\{(\w+)\}/).map((part, i) => (i % 2 ? <bdi key={i}>{values[part] ?? `{${part}}`}</bdi> : part));

/** How long ago, in words. */
export const ago = (ms?: number | null) => {
  if (!ms) return tt("never");
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 2) return tt("just now");
  if (minutes < 60) return tn(minutes, "{n} min ago", "{n} min ago");
  if (minutes < 24 * 60) return tn(Math.round(minutes / 60), "{n} h ago", "{n} h ago");
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(new Date(ms));
};
/** A moment to come, on this phone's clock. */
export const until = (ms: number) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );
/** "3 days" */
export const days = (n: number) => tn(n, "{n} day", "{n} days");

/** The roles as the app calls them. */
export const ROLE: Record<Role, string> = {
  owner: tk("Owner"),
  editor: tk("Can edit"),
  member: tk("Can join in"),
  viewer: tk("Can only view"),
  assistant: tk("Assistant"),
};
/** What each may do, in one line. */
export const ROLE_MEANS: Record<Role, string> = {
  owner: tk("Everything, also people and settings. Needs a passkey."),
  editor: tk("Adds and changes places and the trip info."),
  member: tk("Marks what they want to see and what is done, writes notes, and shares where to meet."),
  viewer: tk("Looks at the map and changes nothing."),
  assistant: tk("Reads the trip, and adds and changes places."),
};
/** How long an invitation works (LIMITS.inviteDays allows 1 to 30). */
export const DAYS = [1, 3, 7, 14, 30];

/** A labelled choice. id: when the focus has to find it again. */
export function Pick<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
  id,
  autoFocus,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  disabled?: boolean;
  id?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="pfield">
      {label}
      <select
        id={id}
        autoFocus={autoFocus}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
