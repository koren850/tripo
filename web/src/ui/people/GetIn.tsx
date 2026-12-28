// Getting in on a device that isn't signed in: an invitation, a code from another device, or an owner's passkey. It says
// the same whether or not there is a trip at this address, so nobody can find out which trips exist.
import { useEffect, useRef, useState } from "react";
import { keepPlaceLink } from "../../lib/placelink";
import { tk, useT } from "../../i18n";
import { hasTrips, recall } from "../home/remembered";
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
  // (/#join asks for a code: loaded again, it would ask once more.)
  if (path === "/" && location.hash === "#join") history.replaceState(null, "", path);
  if (location.pathname === path) location.reload();
  else location.assign(path);
};

const TITLE = {
  "signed-out": tk("You’re signed out"),
  removed: tk("You no longer have access on this device"),
  trip: tk("This address doesn’t open anything here"),
  home: tk("Open your trip"),
};
/** The same with the trip's name, where it is known: someone can be in several. */
const NAMED: Partial<Record<keyof typeof TITLE, string>> = {
  "signed-out": tk("Signed out of “{title}”"),
  removed: tk("You’re no longer in “{title}”"),
};
/** What stands under it. */
const LEAD = {
  "signed-out": tk("One shared map for the whole trip."),
  removed: tk("Ask the trip’s owner for a new invitation."),
  trip: tk("Check it, or sign in if it’s your trip."),
  home: tk("One shared map for the whole trip."),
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
 * reason: "signed-out" (this trip was open here, and the person left), "removed" (it was open, and the sign-in was ended
 * from elsewhere), "trip" (an address this device can't open) or "home". All but the last cover the whole screen. unsent: edits waiting on this phone. onIn: where to go next; without it the
 * trip's page is opened. name: what the trip was called. owner: they were one of its owners, whose passkey is the way back.
 * below: it stands under a page's own title, so its headings are one level lower.
 */
export function GetIn({
  reason = "trip",
  unsent = 0,
  name = "",
  owner = false,
  onIn = open,
  below = false,
}: {
  reason?: keyof typeof TITLE;
  unsent?: number;
  name?: string;
  owner?: boolean;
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
  const codeWay = (
    <form
      className="first"
      onSubmit={(e) => {
        e.preventDefault();
        withCode();
      }}
    >
      <Way>{t("I have a code")}</Way>
      <label htmlFor="incode">{t("Get one where the trip already opens: ⋯ → People → Show a code.")}</label>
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
  );
  const invitationWay = (
    <section>
      <Way>{t("I have an invitation")}</Way>
      <p>{t("Open the link you were sent. If it no longer works, ask the trip’s owner for a new one.")}</p>
    </section>
  );
  const keyWay = (
    <section>
      <Way>{t("I’m an owner")}</Way>
      <Wrong text={byKey.problem} />
      <button type="button" className="btn" disabled={byKey.busy} onClick={withPasskey}>
        {t("Sign in with my passkey")}
      </button>
    </section>
  );
  // /#join is where "Enter a code" leads (worker/join-page.js): there the code comes first.
  const isForCode = reason === "home" && !below;
  // Someone with other trips here most likely wants one of those: the ways back in are folded then.
  const [others] = useState(() => reason !== "home" && hasTrips());
  // The host is told apart from a stranger: their trips open for them, also those they aren't in (home/Visit.tsx).
  const [asHost] = useState(() => reason === "trip" && !!recall()?.host);
  const lead =
    owner && reason === "removed" ? tk("You were an owner of it: your passkey brings you back.") : LEAD[reason];
  const isFolded = others || reason === "removed";
  const page = (
    <div className="getin ways">
      {!below && <Tripo big />}
      <Title className="gettitle">{name && NAMED[reason] ? t(NAMED[reason], { title: name }) : t(TITLE[reason])}</Title>
      {!below && <p className="lead">{t(lead)}</p>}
      {unsent > 0 && <p>{t("Changes not sent yet stay on this device and are sent after you sign in again.")}</p>}
      {asHost && (
        <>
          <p>{t("If it’s the address of a trip you’re not in, you can open it as the admin.")}</p>
          <a className="btn primary" id="openAsHost" href={`/#open/${location.pathname.split("/")[1]}`}>
            {t("Open it as the admin")}
          </a>
        </>
      )}
      {owner && <div className="waycard">{keyWay}</div>}
      {others && (
        <a className={`btn${asHost || owner ? "" : " primary"}`} href="/#trips">
          {t("Your trips")}
        </a>
      )}
      {isFolded ? (
        <details className="waycard">
          <summary>{t("Other ways in")}</summary>
          {reason !== "removed" && invitationWay}
          {codeWay}
          {!owner && keyWay}
        </details>
      ) : (
        <div className="waycard">
          {!isForCode && invitationWay}
          {codeWay}
          {!owner && keyWay}
          {isForCode && invitationWay}
        </div>
      )}
      {reason === "trip" && !others && (
        <p>
          <a href="/">{t("Go to the home page")}</a>
        </p>
      )}
    </div>
  );
  return reason === "home" ? page : <main className="getinpage">{page}</main>;
}
