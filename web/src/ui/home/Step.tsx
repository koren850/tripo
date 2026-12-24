// The frame of every screen behind the home page: Back, the title, and for New trip how far one is.
import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "../../i18n";
import { Icon } from "../icons";

/** The steps' common frame. The heading takes the focus, so that a screen reader starts there. */
export function Step({
  title,
  lead,
  at,
  of,
  onBack,
  children,
}: {
  title: string;
  lead?: string;
  at?: number;
  of?: number;
  onBack: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    h.current?.closest(".homepage")?.scrollTo(0, 0); // (it is what scrolls here, not the window)
    if (!document.activeElement?.matches("input")) h.current?.focus();
  }, [title]);
  return (
    <section className="step">
      <div className="stepbar">
        <button type="button" className="back" onClick={onBack}>
          <Icon n="back" size={18} /> {t("Back")}
        </button>
        {of && (
          <span className="dots" role="img" aria-label={t("Step {n} of {total}", { n: at!, total: of })}>
            {Array.from({ length: of }, (_, i) => (
              <i key={i} className={i < at! ? "on" : ""} />
            ))}
          </span>
        )}
      </div>
      <h1 ref={h} tabIndex={-1}>
        {title}
      </h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  );
}
