// Getting in on a device that isn't signed in: a code from another device, an owner's passkey, or an invitation. It says
// the same whether or not there is a trip at this address, so nobody can find out which trips exist.
import { useEffect, useRef, useState } from "react";
import { keepPlaceLink } from "../../lib/placelink";
import { tk, useT } from "../../i18n";
import { LIMITS } from "../../../../lib/schema.js";
import { Problem, call } from "./api";
import { Tripo } from "../Tripo";
import { Wrong, useWork } from "./ui";
import { askKey, type GetOptions } from "./webauthn";

/** Where a sign-in leads: a trip, or the host's page. */
export type In = { id?: string; slug?: string | null; host?: boolean };
/** Sign in with a passkey alone: it says itself which trip, or the host, it is for. host: only the host's will do; another
 *  one changes nothing here ("forbidden"). */
export async function passkeySignIn({ host }: { host?: boolean } = {}): Promise<In> {
  const response = await askKey(await call<GetOptions>("POST", "/api/passkey/options", {}));
  try {
    return await call<In>("POST", "/api/passkey", { response, host });
  } catch (e) {
    throw e instanceof Problem && e.code === "unauthorized" ? new Problem("old_passkey") : e;
  }
}
/** The same page again keeps the rest of its address, so a link to one place still opens that place. */
const open = (to: In) => {
  // The host, at the address of a trip they aren't in: that trip (Visit.tsx).
  const here = location.pathname.split("/")[1];
  if (to.host && here) return location.assign(`/#open/${here}`);
  const path = to.slug ? `/${to.slug}/` : "/";
  if (location.pathname === path) location.reload();
  else location.assign(path);
};

const TITLE = {
  "signed-out": tk("You’re signed out"),
  trip: tk("Sign in to see this trip"),
  home: tk("Open your trip"),
};
/** Signed in meanwhile in another tab of this browser: then the trip opens here too. */
function useOtherTab(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let asking = false; // coming back gives two events, and one question is enough
    const look = () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      call("GET", `/api/at/${location.pathname.split("/")[1]}`)
        .then(
          () => location.reload(),
          () => {},
        )
        .finally(() => {
          asking = false;
        });
    };
    document.addEventListener("visibilitychange", look);
    addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      removeEventListener("focus", look);
    };
  }, [active]);
}

/**
 * reason: "signed-out" (this trip was open here), "trip" (an address this device can't open) or "home".
 * The first two cover the whole screen. unsent: edits waiting on this phone. onIn: where to go next; without it the
 * trip's page is opened. below: it stands under a page's own title, so its headings are one level lower.
 */
export function GetIn({
  reason = "trip",
  unsent = 0,
  onIn = open,
  below = false,
}: {
  reason?: keyof typeof TITLE;
  unsent?: number;
  onIn?: (to: In) => void;
  below?: boolean;
}) {
  const t = useT();
  const Title = below ? "h2" : "h1";
  const Way = below ? "h3" : "h2";
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState(false); // the code in the field was tried, and it doesn't work
  const byCode = useWork();
  const byKey = useWork();
  useEffect(keepPlaceLink, []);
  useOtherTab(reason !== "home");
  // A code that doesn't work: back in its field, ready to be typed over.
  useEffect(() => {
    if (!refused || byCode.busy) return;
    field.current?.focus();
    field.current?.select();
  }, [refused, byCode.busy]);
  const withCode = async () => {
    const to = await byCode.run(() =>
      call<In>("POST", "/api/code", { code }).catch((e) => {
        if (e instanceof Problem && e.code === "unauthorized") {
          setRefused(true);
          throw new Problem(
            "said",
            t("This code doesn’t work. It works once and for 10 minutes: make a new one on your other device."),
          );
        }
        if (e instanceof Problem && e.code === "forbidden")
          throw new Problem(
            "said",
            t(
              "You’re signed in on as many devices as allowed. Sign one out, or ask an owner to allow one more. Then make a new code.",
            ),
          );
        throw e;
      }),
    );
    if (to) onIn(to);
  };
  const withPasskey = async () => {
    const to = await byKey.run(() =>
      passkeySignIn().catch((e) => {
        if (e instanceof Problem && e.code === "old_passkey")
          throw new Problem(
            "said",
            t("This passkey isn’t used here any more. Try another one, or ask for a new invitation."),
          );
        throw e;
      }),
    );
    if (to) onIn(to);
  };
  const page = (
    <div className="getin ways">
      {!below && <Tripo big />}
      <Title className="gettitle">{t(TITLE[reason])}</Title>
      {!below && <p className="lead">{t("One shared map for the whole trip.")}</p>}
      {unsent > 0 && <p>{t("Changes not sent yet stay on this phone and are sent after you sign in again.")}</p>}
      <div className="waycard">
        <form
          className="first"
          onSubmit={(e) => {
            e.preventDefault();
            withCode();
          }}
        >
          <Way>{t("I have a code")}</Way>
          <label htmlFor="incode">
            {t("On a device where the trip already opens, press ⋯ → People → Show a code. Type the code here.")}
          </label>
          <input
            id="incode"
            ref={field}
            dir="ltr"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setRefused(false);
            }}
            aria-invalid={refused || undefined}
            aria-describedby={byCode.problem ? "codeProblem" : undefined}
            maxLength={12}
            required
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="ABCD EFGH"
          />
          <Wrong text={byCode.problem} id="codeProblem" />
          <button className="btn primary" disabled={byCode.busy}>
            {t("Sign in with the code")}
          </button>
        </form>
        <section>
          <Way>{t("I’m an owner")}</Way>
          <p>{t("Owners need no code and no link, only their passkey.")}</p>
          <Wrong text={byKey.problem} />
          <button type="button" className="btn" disabled={byKey.busy} onClick={withPasskey}>
            {t("Sign in with my passkey")}
          </button>
        </section>
        <section>
          <Way>{t("I have an invitation")}</Way>
          <p>
            {t(
              "Open its link and press “Join the trip”. A personal invitation works once, usually for {n} days. If yours is used up, ask the trip’s owner for a new one.",
              { n: LIMITS.inviteDays.default },
            )}
          </p>
        </section>
      </div>
    </div>
  );
  return reason === "home" ? page : <main className="getinpage">{page}</main>;
}
