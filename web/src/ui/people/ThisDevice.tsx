// What everyone can do for themselves: add another phone with a code, and sign this device out.
import { useEffect, useState } from "react";
import { noteLeaving } from "../../data/here";
import { memory } from "../../data/memory";
import { useApp } from "../../data/store";
import { tn, useT } from "../../i18n";
import { CODE } from "../../../../lib/schema.js";
import { holdDraft } from "../../lib/editing";
import { peopleApi, type Me } from "./api";
import { useFocusBack } from "./focus";
import { ConfirmBox, OnceTitle, Wrong, until, useWork, withNames } from "./ui";

type Code = { code: string; expires_at: number };
/** The code for another phone, shown once. */
function CodeBox({ code, name, owner, onClose }: { code: Code; name: string; owner: boolean; onClose: () => void }) {
  const t = useT();
  useFocusBack("showCode");
  useEffect(() => holdDraft(), []); // a new version of the app must not load the page again under it
  return (
    <section className="linkbox" aria-labelledby="codeTitle">
      <OnceTitle level="h4" shows={code.code} id="codeTitle">
        {withNames(t("Code for another phone of {name}"), { name })}
      </OnceTitle>
      <output className="pcode" dir="ltr" aria-label={t("Code: {code}", { code: code.code.split("").join(" ") })}>
        {code.code.slice(0, 4)} {code.code.slice(4)}
      </output>
      <ol className="small">
        <li>{withNames(t("On the other phone, open {site}"), { site: <span dir="ltr">{location.host}</span> })}</li>
        <li>{t("Type this code under “I have a code”.")}</li>
        {owner && <li>{t("Then check your passkey there, to manage the trip from it.")}</li>}
      </ol>
      <p className="small">
        {withNames(
          t(
            "It works once, until {when}, and signs in as {name}: don’t send it to others. Keep this device signed in until then.",
            { when: until(code.expires_at) },
          ),
          { name },
        )}
      </p>
      <button type="button" className="btn" onClick={onClose}>
        {t("Close")}
      </button>
    </section>
  );
}

/** "Add a phone" and "Sign out", for everyone. */
export function ThisDevice({ tripId, me, onLeft }: { tripId: string; me: Me; onLeft: () => void }) {
  const t = useT();
  const api = peopleApi(tripId);
  const add = useWork();
  const leave = useWork();
  const unsent = useApp((s) => s.pending);
  const [code, setCode] = useState<Code | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // expires_at is by this phone's clock, which may be hours away from the server's
    if (!code) return;
    const id = window.setTimeout(() => setCode(null), Math.max(0, code.expires_at - Date.now()));
    return () => clearTimeout(id);
  }, [code]);
  const owner = me.role === "owner" || me.passkey === "confirm";
  return (
    <section className="thisdevice" aria-label={t("This device")}>
      <h3>{t("Add a phone")}</h3>
      {code ? (
        <CodeBox code={code} name={me.name} owner={owner} onClose={() => setCode(null)} />
      ) : (
        <>
          <p className="small">
            {t(
              "Use the trip on another phone or computer too, or from your iPhone’s home screen: that asks for a code once.",
            )}
          </p>
          <button
            type="button"
            className="btn"
            id="showCode"
            disabled={add.busy}
            onClick={async () => {
              const c = await add.run(api.code);
              if (c) setCode({ ...c, expires_at: Date.now() + CODE.ttlMs });
            }}
          >
            {t("Show a code")}
          </button>
        </>
      )}
      <Wrong text={add.problem} />
      <h3>{t("Sign out this device")}</h3>
      {leaving ? (
        <ConfirmBox
          danger
          yes={t("Sign out")}
          no={t("Stay signed in")}
          busy={leave.busy}
          from="leaveTrip"
          onYes={async () => {
            memory.leaving = true;
            noteLeaving(useApp.getState().mySession);
            if (await leave.run(api.leave)) onLeft();
            else {
              memory.leaving = false;
              noteLeaving(null);
            }
          }}
          onNo={() => setLeaving(false)}
          more={
            unsent > 0 && (
              <p className="pwrong">
                {tn(
                  unsent,
                  "{n} change has not been sent yet. It waits here until you sign in again.",
                  "{n} changes have not been sent yet. They wait here until you sign in again.",
                )}
              </p>
            )
          }
        >
          {owner
            ? t("The trip is removed from this device. You can come back with your passkey.")
            : t(
                "The trip is removed from this device. To come back you need a code from another device of yours, or a new invitation from an owner.",
              )}
        </ConfirmBox>
      ) : (
        <button type="button" className="btn" id="leaveTrip" onClick={() => setLeaving(true)}>
          {t("Sign out…")}
        </button>
      )}
      <Wrong text={leave.problem} />
    </section>
  );
}
