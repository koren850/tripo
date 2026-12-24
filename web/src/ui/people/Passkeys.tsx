// Passkeys, for the owners of a trip and for the host: making the first one, showing it on a new device, and the list.
import { useCallback, useEffect, useState } from "react";
import { t as tt, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.js";
import { Problem, tripKeys, why, type KeyApi, type PasskeyRow } from "./api";
import { Dialog, checkKey, sure } from "./sure";
import { Wrong, ago, useWork } from "./ui";
import { createKey, deviceKind, type CreateOptions } from "./webauthn";

/** Make a passkey on this device and save it on the server. Meanwhile the last check may have become too old: then it is asked
 *  for, and the new passkey is saved all the same. Otherwise the device would keep one that opens nothing. */
export const makeKey = async (keys: KeyApi, options?: CreateOptions) => {
  const made = await createKey(options || (await keys.options("create")));
  await sure(keys, () => keys.create(made, deviceKind()));
};
type Need = { need: "create" | "confirm"; tripId: string; onDone: () => void };

/** What `me.passkey` asks for. onDone: the person now has an owner's rights, so load the trip again. onUnsure: refused, or no
 *  answer, so look again what is needed; without it that is onDone too, for a page that only loads the trip again. */
export function PasskeyCard({
  need,
  tripId,
  onDone,
  onUnsure = onDone,
  later,
}: Need & { onUnsure?: () => void; later?: () => void }) {
  const t = useT();
  const keys = tripKeys(tripId);
  const { busy, problem, run } = useWork();
  const go = async () => {
    let stale = false; // refused or no answer: what is asked here may have been done or withdrawn meanwhile, so look again
    const done = await run(
      async () => {
        try {
          await (need === "create" ? makeKey(keys) : checkKey(keys));
        } catch (e) {
          stale = !(e instanceof Problem && ["cancelled", "no_passkeys"].includes(e.code));
          throw e;
        }
        return true;
      },
      need === "create" ? t("Your passkey is ready") : undefined,
    );
    if (done) onDone();
    else if (stale) onUnsure();
  };
  return (
    <div className="pkcard">
      {need === "create" ? (
        <>
          <p>
            {t(
              "Owners sign in with a passkey: your face, fingerprint or screen lock, instead of a password. Until you create it, you can’t manage the trip.",
            )}
          </p>
          <p className="small">
            {t(
              "Your phone keeps the passkey and never sends your face or fingerprint. If you had a passkey for this trip before, the new one replaces it and your other devices are signed out.",
            )}
          </p>
        </>
      ) : (
        <>
          <p>{t("You’re an owner of this trip. On this device you can only look, until you check your passkey.")}</p>
          <p className="small">
            {t(
              "No passkey any more? Ask another owner for a new invitation, or whoever runs this site: they can always let you back in.",
            )}
          </p>
        </>
      )}
      <Wrong text={problem} />
      <div className="row">
        <button type="button" className="btn primary" disabled={busy} onClick={go}>
          {need === "create" ? t("Create my passkey") : t("Check my passkey")}
        </button>
        {later && (
          <button type="button" className="btn" onClick={later}>
            {t("Not now")}
          </button>
        )}
      </div>
    </div>
  );
}

const putOff = new Set<string>(); // trips where they said "not now", until the app is opened again
/** The same as a dialog, once per start. The card stays in People. */
export function PasskeyPrompt(p: Need) {
  const t = useT();
  const [open, setOpen] = useState(!putOff.has(p.tripId));
  if (!open) return null;
  const later = () => {
    putOff.add(p.tripId);
    setOpen(false);
  };
  return (
    <Dialog title={p.need === "create" ? t("Create your passkey") : t("Check your passkey")} onClose={later}>
      <PasskeyCard {...p} later={later} />
    </Dialog>
  );
}

/** Your passkeys: listed, one more, removed (never the last one). */
export function Passkeys({ keys }: { keys: KeyApi }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [list, setList] = useState<PasskeyRow[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ at: number; options: CreateOptions } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const load = useCallback(
    () =>
      keys.list().then(
        (l) => {
          setList(l);
          setFailed(null);
        },
        (e) => setFailed(why(e)),
      ),
    [keys],
  );
  useEffect(() => {
    load();
  }, [load]);
  const ask = () => sure(keys, () => keys.options("create")); // the server takes an answer for five minutes: later it is asked again
  const name = (k: PasskeyRow) => k.label || tt("Passkey");
  return (
    <section className="pblock">
      <h3>{t("Your passkeys")}</h3>
      <p className="small">
        {t(
          "A passkey is how you sign in and prove that it’s you. Have a second one, on another device or a security key, so that losing one phone doesn’t lock you out.",
        )}
      </p>
      <Wrong text={failed} />
      <ul className="devs">
        {list?.map((k) => (
          <li key={k.id}>
            <span className="dname">
              {name(k)}
              <br />
              <span className="small">
                {t("made {when} · last used {used}", { when: ago(k.created_at), used: ago(k.last_used) })}
              </span>
            </span>
            {list.length > 1 && removing !== k.id && (
              <button
                type="button"
                className="btn small-btn"
                aria-label={t("Remove the passkey “{name}”", { name: name(k) })}
                onClick={() => setRemoving(k.id)}
              >
                {t("Remove")}
              </button>
            )}
            {removing === k.id && (
              <div className="rollbox">
                <p className="small">
                  {t(
                    "This passkey will stop working here. Delete it from that device’s passwords too, so that it isn’t offered any more.",
                  )}
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="btn small-btn danger"
                    disabled={busy}
                    onClick={async () => {
                      if (await run(() => sure(keys, () => keys.remove(k.id)), t("Passkey removed"))) setRemoving(null);
                      load();
                    }}
                  >
                    {t("Remove it")}
                  </button>
                  <button type="button" className="btn small-btn" onClick={() => setRemoving(null)}>
                    {t("Keep")}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Wrong text={problem} />
      {/* Two presses: Safari wants one for each time it asks for a face or fingerprint. */}
      {!adding ? (
        <button
          type="button"
          className="btn"
          disabled={busy || !list}
          onClick={async () => {
            const options = await run(ask);
            setAdding(options && { at: Date.now(), options });
          }}
        >
          {t("Add a passkey…")}
        </button>
      ) : (
        <div className="rollbox">
          <p className="small">
            {t(
              "Your browser asks where to keep it: this device, another phone (it shows a QR code to scan) or a security key.",
            )}
          </p>
          <div className="row">
            <button
              type="button"
              className="btn small-btn primary"
              disabled={busy}
              onClick={async () => {
                await run(async () => {
                  await makeKey(keys, Date.now() - adding.at < LIMITS.challengeMs / 2 ? adding.options : await ask());
                  return true;
                }, t("Passkey added"));
                setAdding(null);
                load();
              }}
            >
              {t("Create the passkey")}
            </button>
            <button type="button" className="btn small-btn" onClick={() => setAdding(null)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
