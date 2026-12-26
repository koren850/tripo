// Asking for the passkey again before something dangerous. The server decides when: it answers "passkey_needed" if the
// last check is older than a few minutes. Used on every screen: await sure(tripKeys(id), () => the request).
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { focusHeading } from "../../lib/focus";
import { fadeAway } from "../../lib/motion";
import { useBackStep } from "../../lib/nav";
import { Problem, type KeyApi } from "./api";
import { focusLost } from "./focus";
import { Wrong, useWork } from "./ui";
import { askKey } from "./webauthn";

/** A dialog over everything. The browser keeps the focus inside and closes it with Escape; the phone's Back closes it too.
 *  step: for one whose content changes. The pressed button goes with the old content, so the new one's title gets the
 *  focus, unless something in it has taken it. at: where it stands, for a menu at its button; a press beside it closes it.
 *  leaves: how it goes, if not just fading. */
export function Dialog({
  title,
  step,
  at,
  leaves = fadeAway,
  onClose,
  children,
}: {
  title: string;
  step?: string | null;
  at?: CSSProperties;
  leaves?: (dialog: HTMLDialogElement) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useBackStep(true, onClose);
  // Closed while it is still in the page: the focus then goes back to what opened it.
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => {
      leaves(d); // (first: closed, there is nothing to see any more)
      d.close();
    };
  }, []);
  useEffect(() => {
    const heading = ref.current?.querySelector("h2");
    if (step && heading && focusLost()) focusHeading(heading);
  }, [step]);
  return (
    <dialog
      ref={ref}
      className={`pdialog${at ? " at" : ""}`}
      style={at}
      aria-label={title}
      onClick={(e) => {
        if (at && e.target === e.currentTarget) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

/** Ask for the passkey, and tell the server. */
export const checkKey = async (keys: KeyApi) => {
  await keys.confirm(await askKey(await keys.options("confirm")));
};

/** The question before an important step. done(true): the passkey was checked. */
function Ask({ keys, done }: { keys: KeyApi; done: (ok: boolean) => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const over = useApp((s) => s.signedOut || s.deleted);
  useEffect(() => {
    if (over) done(false);
  }, [over]); // signed out meanwhile: there is nothing left to ask for
  return (
    <Dialog title={t("Is it you?")} onClose={() => done(false)}>
      <p>
        {t(
          "This is an important step, so please check your passkey again: your face, fingerprint or screen lock. It then counts for five minutes.",
        )}
      </p>
      <Wrong text={problem} />
      <div className="row">
        <button
          type="button"
          className="btn primary"
          autoFocus
          disabled={busy}
          onClick={async () => {
            if (
              await run(async () => {
                await checkKey(keys);
                return true;
              })
            )
              done(true);
          }}
        >
          {t("Check my passkey")}
        </button>
        <button type="button" className="btn" onClick={() => done(false)}>
          {t("Cancel")}
        </button>
      </div>
    </Dialog>
  );
}

/** Do `work`; if the server wants the passkey first, ask for it and do it again. Closing the question throws "dismissed". */
export async function sure<T>(keys: KeyApi, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if ((e as { code?: string })?.code !== "passkey_needed") throw e;
  }
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const ok = await new Promise<boolean>((done) => root.render(<Ask keys={keys} done={done} />));
  root.unmount();
  box.remove();
  if (!ok) throw new Problem("dismissed");
  return work();
}
