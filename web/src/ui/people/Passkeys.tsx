// Passkeys, for the owners of a trip and for the host: making the first one, showing it on a new device, and the list.
import { useCallback, useEffect, useState } from "react";
import { t as tt, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.ts";
import { Problem, tripKeys, why, type KeyApi, type PasskeyRow } from "./api";
import { Dialog, checkKey, sure } from "./sure";
import { ConfirmBox, Wrong, ago, useWork } from "./ui";
import { createKey, deviceKind, type CreateOptions } from "./webauthn";

/** Make a passkey on this device and save it on the server. Meanwhile the last check may have become too old: then it is asked
 *  for, and the new passkey is saved all the same. Otherwise the device would keep one that opens nothing. */
export const makeKey = async (keys: KeyApi, options?: CreateOptions) => {
  const made = await createKey(options || (await keys.options("create")));
  await sure(keys, () => keys.create(made, deviceKind()));
};
/** first: the trip was joined or made just now, so there can be no older passkey for it. */
type Need = { need: "create" | "confirm"; tripId: string; onDone: () => void; first?: boolean };

/** What `me.passkey` asks for. onDone: the person now has an owner's rights, so load the trip again. onUnsure: refused, or no
 *  answer, so look again what is needed; without it that is onDone too, for a page that only loads the trip again. */
export function PasskeyCard({
  need,
  tripId,
  onDone,
  onUnsure = onDone,
  later,
  first,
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
            {t("This device keeps the passkey and never sends your face or fingerprint.")}
            {!first && (
              <>
                {" "}
                {t(
                  "If you had a passkey for this trip before, the new one replaces it and your other devices are signed out.",
                )}
              </>
            )}
          </p>
        </>
      ) : (
        <>
          <p>{t("You’re an owner of this trip. On this device you can only look, until you check your passkey.")}</p>
          <p className="small">
            {t(
              "Did you make it on another device? Then choose the way your browser offers for a phone or tablet nearby, and use that one.",
            )}
          </p>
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

const LATER = "tm-passkey-later"; // in sessionStorage: trips where they said "not now", until the app is opened again
const putOff = new Set<string>();
try {
  for (const id of JSON.parse(sessionStorage.getItem(LATER) || "[]")) putOff.add(id);
} catch {}
/** They said "Not now" about this trip: don't ask again at once, also not on the page that is loaded next. */
export function notNow(tripId: string) {
  putOff.add(tripId);
  try {
    sessionStorage.setItem(LATER, JSON.stringify([...putOff]));
  } catch {}
}
/** The same as a dialog, once per start. The card stays in People. */
export function PasskeyPrompt(p: Need) {
  const t = useT();
  const [open, setOpen] = useState(!putOff.has(p.tripId));
  if (!open) return null;
  const later = () => {
    notNow(p.tripId);
    setOpen(false);
  };
  return (
    <Dialog title={p.need === "create" ? t("Create your passkey") : t("Check your passkey")} onClose={later}>
      <PasskeyCard {...p} later={later} />
    </Dialog>
  );
}

/** A passkey that is being added: the server's options for it, and when they came. */
type Adding = { at: number; options: CreateOptions };
/** Your passkeys: listed, one more, removed (never the last one). host: they are the host's, not those of a trip's owner.
 *  onRemoved: one was removed, which signs the host's other devices out. */
export function Passkeys({ keys, host, onRemoved }: { keys: KeyApi; host?: boolean; onRemoved?: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [list, setList] = useState<PasskeyRow[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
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
  // The server takes an answer for five minutes: later it is asked again.
  const ask = () => sure(keys, () => keys.options("create"));
  const begin = async () => {
    const options = await run(ask);
    setAdding(options && { at: Date.now(), options });
  };
  const create = async ({ at, options }: Adding) => {
    await run(async () => {
      await makeKey(keys, Date.now() - at < LIMITS.challengeMs / 2 ? options : await ask());
      return true;
    }, t("Passkey added"));
    setAdding(null);
    load();
  };
  const remove = async (k: PasskeyRow) => {
    if (await run(() => sure(keys, () => keys.remove(k.id)), t("Passkey removed"))) {
      setRemoving(null);
      onRemoved?.();
    }
    load();
  };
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
              <bdi>{name(k)}</bdi>
              <br />
              <span className="small">
                {t("made {when} · last used {used}", { when: ago(k.created_at), used: ago(k.last_used) })}
              </span>
            </span>
            {list.length > 1 && removing !== k.id && (
              <button
                type="button"
                className="btn small-btn"
                id={`passkey-${k.id}`}
                aria-label={t("Remove the passkey “{name}”", { name: name(k) })}
                onClick={() => setRemoving(k.id)}
              >
                {t("Remove")}
              </button>
            )}
            {removing === k.id && (
              <ConfirmBox
                danger
                yes={t("Remove it")}
                no={t("Keep")}
                busy={busy}
                from={`passkey-${k.id}`}
                onYes={() => remove(k)}
                onNo={() => setRemoving(null)}
              >
                {t(
                  "This passkey will stop working here. Delete it from that device’s passwords too, so that it isn’t offered any more.",
                )}{" "}
                {host
                  ? t("Your other devices are signed out as admin.")
                  : t(
                      "Your other devices stay signed in, but can only look until you check a passkey there. To sign one out, open your own name in the list of people.",
                    )}
              </ConfirmBox>
            )}
          </li>
        ))}
      </ul>
      <Wrong text={problem} />
      {/* Two presses: Safari wants one for each time it asks for a face or fingerprint. */}
      {!adding ? (
        <button type="button" className="btn" id="addPasskey" disabled={busy || !list} onClick={begin}>
          {t("Add a passkey…")}
        </button>
      ) : (
        <ConfirmBox
          yes={t("Create the passkey")}
          busy={busy}
          from="addPasskey"
          onYes={() => create(adding)}
          onNo={() => setAdding(null)}
        >
          {t(
            "Your browser asks where to keep it: this device, another phone (it shows a QR code to scan) or a security key.",
          )}
        </ConfirmBox>
      )}
    </section>
  );
}
