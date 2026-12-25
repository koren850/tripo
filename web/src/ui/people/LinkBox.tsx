// A link that is shown only once: an invitation, or an assistant's address. First whose it is and the ways to send it, then
// the link itself and its QR code.
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { holdDraft } from "../../lib/editing";
import { t as tt, useT } from "../../i18n";
import { useFocusBack } from "./focus";
import { qr } from "./qr";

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

/** The title of something that appears once. It is scrolled to and takes the focus, so that nobody misses it. shows: what
 *  is shown; when that changes, it is new. level: of the heading, one below what it stands under. */
export function OnceTitle({
  level: Heading = "h3",
  shows,
  id,
  children,
}: {
  level?: "h2" | "h3" | "h4";
  shows: string;
  id?: string;
  children: ReactNode;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: "start" });
  }, [shows]); // once, not each time the list changes
  return (
    <Heading className="oncetitle" id={id} ref={title} tabIndex={-1}>
      {children}
    </Heading>
  );
}

/** A link that can't be shown again (the server keeps only a hash of it). message: what is shared with it. scan: with a QR
 *  code. from: the id of the button that made it, which gets the focus back when the box is closed. */
export function LinkBox({
  title,
  level,
  link,
  message,
  scan,
  from,
  children,
  onDone,
}: {
  title: ReactNode;
  level?: "h2" | "h3" | "h4";
  link: string;
  message?: string;
  scan?: boolean;
  from?: string;
  children: ReactNode;
  onDone: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const text = message ? `${message}\n${link}` : link;
  useFocusBack(from);
  useEffect(() => holdDraft(), []); // a new version of the app must not load the page again under it
  return (
    <section className="linkbox" aria-labelledby={titleId}>
      <OnceTitle level={level} shows={link} id={titleId}>
        {title}
      </OnceTitle>
      <div className="small">{children}</div>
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
          {t("Close")}
        </button>
      </div>
      <p className="small">{t("It’s shown only now. If it gets lost, make a new one.")}</p>
      <code dir="ltr">{link}</code>
      {scan && <Qr text={link} label={t("QR code of the link")} />}
    </section>
  );
}
