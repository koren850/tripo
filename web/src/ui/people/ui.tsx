// Small pieces the screens of this folder share: running an action, dates, the names of roles, and a link shown once.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { holdDraft } from "../../lib/editing";
import { useApp } from "../../data/store";
import { locale, t as tt, tk, tn, useT } from "../../i18n";
import { why, type Role } from "./api";
import { qr } from "./qr";

/** Run what a button does: one at a time, with what went wrong in words. `run` gives the result, or null if it failed. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useCallback(async <T,>(work: () => Promise<T>, done?: string): Promise<T | null> => {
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
 *  of the last request, `got` that of the list shown, so `got > n` means: asked for after `n = asked()`. */
export function useList<T>(get: () => Promise<T>) {
  const last = useRef(0);
  const [{ list, got }, setList] = useState<{ list: T | null; got: number }>({ list: null, got: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(async () => {
    const n = ++last.current;
    try {
      const l = await get();
      setList((x) => (n > x.got ? { list: l, got: n } : x));
      setFailed(null);
    } catch (e) {
      setFailed(why(e));
    }
  }, [get]);
  return { list, got, failed, load, asked: useCallback(() => last.current, []) };
}
/** What went wrong, read out by a screen reader. */
export const Wrong = ({ text }: { text: string | null }) =>
  text ? (
    <p className="pwrong" role="alert">
      {text}
    </p>
  ) : null;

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

/** A labelled choice. */
export function Pick<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="pfield">
      {label}
      <select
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

/** "Are you sure?", in place: what will happen (children), and two buttons. no: "Cancel" unless it says something else. */
export function ConfirmBox({
  children,
  yes,
  no,
  danger,
  busy,
  onYes,
  onNo,
}: {
  children: ReactNode;
  yes: string;
  no?: string;
  danger?: boolean;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useT();
  return (
    <div className="rollbox">
      <p className="small">{children}</p>
      <div className="row">
        <button
          type="button"
          className={`btn small-btn ${danger ? "danger" : "primary"}`}
          disabled={busy}
          onClick={onYes}
        >
          {yes}
        </button>
        <button type="button" className="btn small-btn" onClick={onNo}>
          {no || t("Cancel")}
        </button>
      </div>
    </div>
  );
}

/** Dark on white in both themes, with its white edge: cameras need both. */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, d } = useMemo(() => {
    const rows = qr(text);
    return {
      size: rows.length + 8,
      d: rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join(""),
    };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path d={d} />
    </svg>
  );
}

/** Put a text on the clipboard, and say so. */
export async function copy(text: string) {
  const { toast } = useApp.getState();
  try {
    await navigator.clipboard.writeText(text);
    toast(tt("Copied"));
  } catch {
    toast(tt("Couldn’t copy"));
  }
}

/** A link that can't be shown again (the server keeps only a hash of it). message: what is shared with it. */
export function LinkBox({
  title,
  link,
  message,
  scan,
  children,
  onDone,
}: {
  title: string;
  link: string;
  message?: string;
  scan?: boolean;
  children: ReactNode;
  onDone: () => void;
}) {
  const t = useT();
  const text = message ? `${message}\n${link}` : link;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [link]); // once, not each time the list changes
  return (
    <section className="linkbox" aria-label={title} ref={ref}>
      <b>{title}</b>
      <div className="small">{children}</div>
      {scan && <Qr text={link} label={t("QR code of the link")} />}
      <code dir="ltr">{link}</code>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => copy(text)}>
          {t("Copy")}
        </button>
        {message && (
          <a
            className="btn"
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp
          </a>
        )}
        {message && matchMedia("(pointer: coarse)").matches && (
          <a className="btn" href={`sms:?&body=${encodeURIComponent(text)}`}>
            SMS
          </a>
        )}
        {message && "share" in navigator && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              navigator.share({ text }).catch(() => {});
            }}
          >
            {t("Share…")}
          </button>
        )}
        <button type="button" className="btn" onClick={onDone}>
          {t("Done")}
        </button>
      </div>
      <p className="small">{t("It’s shown only now. If it gets lost, make a new one.")}</p>
    </section>
  );
}
