// The server's routes for people, devices and passkeys, as these screens call them (docs/API.md).
// The trip is always named by its id, so nothing here depends on which trip the rest of the app has open.
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { isVisitor } from "../../lib/roster";
import { t } from "../../i18n";
import { heardOfHost } from "../home/remembered";
import type { CreateOptions, GetOptions } from "./webauthn";

/** The roles, as in lib/schema.d.ts. */
export type Role = "owner" | "editor" | "member" | "viewer" | "assistant";
/** Who is signed in: `me` of GET docs. passkey: what to ask of them now ("create", or "confirm": show it once more). */
export type Me = { id: string; name: string; role: string; passkey?: "create" | "confirm" };
/** A device where a person is signed in. */
export type Device = { id: string; device: string | null; created_at: number; last_seen: number | null };
/** An invitation that still works. person_id null: the group link. */
export type Invite = {
  id: string;
  person_id: string | null;
  role: Role | null;
  created_at: number;
  expires_at: number;
  max_uses: number;
  uses: number;
};
/** What only an owner gets is optional. owner_until: is to be an owner, once their passkey is there. */
export type Person = {
  id: string;
  name: string;
  role: Role;
  lang: string;
  max_devices?: number;
  revoked_at?: number | null;
  owner_until?: number | null;
  passkeys?: number;
  connected?: boolean;
  site?: true; // an assistant of the whole site: its address is not this trip's
  last_used?: number | null; // when an assistant's address was last used; null: never
  invite?: Invite | null;
  devices?: Device[];
};
/** What the trip's settings let assistants do. */
export type Allow = { delete?: boolean; settings?: boolean };
/** One of your passkeys. */
export type PasskeyRow = { id: string; label: string | null; created_at: number; last_used: number | null };
/** Where a sign-in leads. */
export type Trip = { id: string; slug: string | null };

/** code: the server's error code, or "offline" (no answer), or "cancelled" and "no_passkeys" (webauthn.ts). */
export class Problem extends Error {
  constructor(
    public code: string,
    message = code,
  ) {
    super(message);
  }
}

/** One request to the server. Throws a Problem when it is refused or there is no answer. */
export async function call<T = { ok: true }>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Problem("offline");
  }
  const j = await r.json().catch(() => null);
  if (j) heardOfHost(method, path, r.ok, j);
  if (r.ok && j) return j as T;
  throw new Problem(j?.error || "unavailable", j?.message);
}

/** The passkeys of one place: a trip, or the host's. */
export type KeyApi = {
  options: { (purpose: "create"): Promise<CreateOptions>; (purpose: "confirm"): Promise<GetOptions> };
  create: (response: unknown, label: string) => Promise<unknown>;
  confirm: (response: unknown) => Promise<unknown>;
  list: () => Promise<PasskeyRow[]>;
  remove: (id: string) => Promise<unknown>;
};
const keyApi = (base: string): KeyApi => ({
  options: (purpose: string) => call<any>("POST", `${base}/passkeys/options`, { purpose }),
  create: (response, label) => call("POST", `${base}/passkeys`, { response, label }),
  confirm: (response) => call("POST", `${base}/passkeys/confirm`, { response }),
  list: async () => {
    const r = await call<PasskeyRow[] | { passkeys: PasskeyRow[] }>("GET", `${base}/passkeys`);
    return Array.isArray(r) ? r : r.passkeys;
  },
  remove: (id) => call("DELETE", `${base}/passkeys/${encodeURIComponent(id)}`),
});
/** The host's passkeys. */
export const hostKeys = keyApi("/api/host");
/** An owner's passkeys in one trip. The host who only looks at it has none there: the site checks theirs, and tells the trip
 *  by opening it once more. */
export function tripKeys(tripId: string): KeyApi {
  const keys = keyApi(`/t/${tripId}/api`);
  const isVisit = () => HERE.id === tripId && isVisitor(useApp.getState().meId);
  return {
    ...keys,
    options: ((purpose: "create" | "confirm") =>
      isVisit() ? hostKeys.options(purpose as "confirm") : keys.options(purpose as "confirm")) as KeyApi["options"],
    confirm: async (response) => {
      if (!isVisit()) return keys.confirm(response);
      await hostKeys.confirm(response);
      return call("POST", `/api/trips/${tripId}/visit`, {});
    },
  };
}

/** An invitation that was just made: the server can't show it again. */
export type NewLink = { join: string; expires_at: number };
/** Everything about the people of one trip. */
export function peopleApi(tripId: string) {
  const at = `/t/${tripId}/api`;
  const one = (id: string) => `${at}/people/${encodeURIComponent(id)}`;
  return {
    list: () => call<Person[]>("GET", `${at}/people`),
    invites: () => call<Invite[]>("GET", `${at}/invites`),
    add: (p: { name: string; role: Role; lang: string; max_devices: number; days: number }) =>
      call<NewLink & { person: Person }>("POST", `${at}/people`, p),
    change: (id: string, patch: { name?: string; role?: Role; lang?: string; max_devices?: number }) =>
      call("PATCH", one(id), patch),
    remove: (id: string) => call("DELETE", one(id)),
    restore: (id: string) => call("POST", `${one(id)}/restore`, {}),
    signOut: (id: string, device?: string) => call("POST", `${one(id)}/signout`, device ? { device } : {}),
    invite: (person: string, days: number) => call<NewLink>("POST", `${at}/invites`, { person, days }),
    groupLink: (g: { role: Role; days: number; max_uses: number }) => call<NewLink>("POST", `${at}/invites`, g),
    endInvite: (id: string) => call("DELETE", `${at}/invites/${encodeURIComponent(id)}`),
    addAssistant: (name: string) =>
      call<{ person: Person; token: string }>("POST", `${at}/people`, { name, role: "assistant" }),
    newToken: (id: string) => call<{ person: { id: string }; token: string }>("POST", `${one(id)}/token`, {}),
    /** What assistants may do besides adding and changing places. Send only what changes: another owner may have changed
     *  the rest. */
    allowAssistants: (allow: Allow) =>
      call<{ version: number; data: { assistant?: Allow } }>("PATCH", `${at}/doc/trip/config`, { assistant: allow }),
    signEveryoneOut: (assistants: boolean) =>
      call<{ signedOut: number }>("POST", `${at}/admin/lockdown`, { assistants }),
    code: () => call<{ code: string; expires_at: number }>("POST", `${at}/me/code`, {}),
    leave: () => call("DELETE", `${at}/me`),
  };
}

/** What went wrong, in plain words. */
export function why(e: unknown): string {
  const { code, message } = e instanceof Problem ? e : { code: "", message: "" };
  switch (code) {
    case "said":
      return message; // the screen's own words
    case "offline":
      return t("No connection. Try again when you’re online.");
    case "cancelled":
      if (message !== code) return message; // while one was being created (webauthn.ts)
      return t("Nothing happened: it was cancelled, or this device has no passkey for this.");
    case "no_passkeys":
      return t(
        "This browser can’t use passkeys. Open the page in Safari, Chrome, Edge or Firefox, on a device with a screen lock.",
      );
    case "have_passkey":
      return t("This device already has your passkey.");
    case "passkey_needed":
      return t("Check your passkey first, then try again.");
    case "exists":
      return t("Someone here already has this name.");
    case "invalid_field":
      return t("Use 1 to 40 letters, numbers or spaces. A few words, like “host”, are taken.");
    case "owner_only":
      return t("Only an owner of the trip can do this.");
    case "read_only":
      return t("This trip is archived, so nothing can be changed.");
    case "unauthorized":
      return t("You’re signed out of this trip.");
    case "trip_deleted":
      return t("This trip was deleted.");
    case "not_found":
      return t("That is no longer there. Someone may have changed it.");
    case "rate_limited":
      return t("Too many tries. Wait 15 minutes and try again.");
    case "invalid_argument":
      if (message && message !== code) return message; // falls through
    default:
      return t("That didn’t work. Try again.");
  }
}
