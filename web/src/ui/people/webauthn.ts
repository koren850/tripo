// The browser's side of passkeys: from the server's options to an answer it can check, both as JSON. Written out by hand,
// because PublicKeyCredential.parseCreationOptionsFromJSON() and toJSON() are missing in iPhones before iOS 18.4.
import { t } from "../../i18n";
import { Problem } from "./api";

type Descriptor = { type: "public-key"; id: string };
/** What the server sends for a new passkey: bytes as base64url. */
export type CreateOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials: Descriptor[];
};
/** What it sends for checking one. */
export type GetOptions = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & {
  challenge: string;
  allowCredentials: Descriptor[];
};

/* Bytes travel as base64url: base64 with - and _ in place of + and /, and no = at the end. */
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const text = (b: ArrayBuffer) =>
  btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const list = (l: Descriptor[]) => l.map((d) => ({ ...d, id: bytes(d.id) }));

/** Whether this browser knows passkeys. */
export const canUsePasskeys = () => typeof PublicKeyCredential === "function" && !!navigator.credentials;

/** Ask the browser. Call it from a press of a button: Safari refuses otherwise. cancelled: what to say when nothing comes
 *  of it, where that isn't what why() in api.ts says. */
async function ask(work: () => Promise<Credential | null>, cancelled?: string): Promise<PublicKeyCredential> {
  if (!canUsePasskeys()) throw new Problem("no_passkeys");
  try {
    const c = await work();
    if (c) return c as PublicKeyCredential;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === "InvalidStateError") throw new Problem("have_passkey");
    if (name === "NotSupportedError" || name === "SecurityError") throw new Problem("no_passkeys");
    if (name !== "NotAllowedError" && name !== "AbortError") throw e;
  }
  throw new Problem("cancelled", cancelled);
}
const answer = (c: PublicKeyCredential, response: Record<string, unknown>) => ({
  id: c.id,
  rawId: c.id,
  type: c.type,
  authenticatorAttachment: c.authenticatorAttachment ?? undefined,
  clientExtensionResults: {},
  response,
});

/** The browser makes a passkey. → what the server checks. */
export async function createKey(o: CreateOptions) {
  const c = await ask(
    () =>
      navigator.credentials.create({
        publicKey: {
          ...o,
          challenge: bytes(o.challenge),
          user: { ...o.user, id: bytes(o.user.id) },
          excludeCredentials: list(o.excludeCredentials),
        },
      }),
    t("No passkey was created: it was cancelled, or this device has no screen lock."),
  );
  const r = c.response as AuthenticatorAttestationResponse;
  return answer(c, {
    clientDataJSON: text(r.clientDataJSON),
    attestationObject: text(r.attestationObject),
    transports: r.getTransports?.() || [],
  });
}
/** The browser asks for one. → what the server checks. */
export async function askKey(o: GetOptions) {
  const c = await ask(() =>
    navigator.credentials.get({
      publicKey: { ...o, challenge: bytes(o.challenge), allowCredentials: list(o.allowCredentials) },
    }),
  );
  const r = c.response as AuthenticatorAssertionResponse;
  return answer(c, {
    clientDataJSON: text(r.clientDataJSON),
    authenticatorData: text(r.authenticatorData),
    signature: text(r.signature),
    userHandle: r.userHandle ? text(r.userHandle) : undefined,
  });
}

/** What to look for in the browser's description of itself, in this order: an iPhone's also says "Mac OS X", Android's
 *  "Linux". */
const DEVICES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/CrOS/, "Chromebook"],
  [/Linux/, "Linux"],
];
/** What a new passkey is called in the list: the kind of device it was made on. "" when it can't be told. */
export const deviceKind = (ua = navigator.userAgent) => DEVICES.find(([pattern]) => pattern.test(ua))?.[1] ?? "";
