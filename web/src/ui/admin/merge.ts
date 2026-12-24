// Two people changed the settings at once: what each changed, where they meet, and one form out of both.
export type Data = Record<string, unknown>;
const STAMPS = ["updatedAt", "updatedBy"];
const norm = (v: unknown) => JSON.stringify(v ?? null);
/** Only what differs from the settings the form started from. */
export const changes = (patch: Data, was: Data): Data =>
  Object.fromEntries(Object.entries(patch).filter(([k, v]) => norm(v) !== norm(was[k])));
/** Settings that only make sense together: "base: none" means that the categories are all there are, and a map's centre
 *  and offline part lie inside its area. One person's half never goes with the other's. */
const TOGETHER = [
  ["base", "categories"],
  ["center", "bounds", "offline"],
];
/** The settings that both sides changed (with those of mine that belong to them), for showing them side by side. */
export function clashes(mine: Data, base: Data, theirs: Data, whole = false): string[] {
  const all = Object.keys(whole ? { ...base, ...theirs, ...mine } : mine).filter(
    (k) => !STAMPS.includes(k) && norm(mine[k]) !== norm(theirs[k]),
  );
  const hit = all.filter((k) => norm(base[k]) !== norm(theirs[k]));
  return all.filter((k) => hit.includes(k) || TOGETHER.some((g) => g.includes(k) && g.some((x) => hit.includes(x))));
}

/** The other person's settings, with what this form changed besides those in `keys`: still unsaved, but not lost. */
export function theirsAndMine(mine: Data, base: Data, theirs: Data, keys: string[], whole = false): Data {
  const out = { ...theirs };
  for (const k of Object.keys(whole ? { ...base, ...mine } : mine)) {
    if (keys.includes(k) || STAMPS.includes(k) || norm(mine[k]) === norm(base[k])) continue;
    if (mine[k] === undefined || mine[k] === null) delete out[k];
    else out[k] = mine[k];
  }
  return out;
}

/** A form once an answer to its save is here: what the answer says, except where the person has typed on since it was
 *  sent. Those parts stay as they are, still unsaved. */
export function typedOn<F>(now: F, sent: F, answer: F): F {
  if (!now || typeof now !== "object" || Array.isArray(now)) return norm(now) === norm(sent) ? answer : now;
  const a = answer as Data;
  const s = sent as Data;
  return Object.fromEntries(
    Object.entries({ ...a, ...now }).map(([k, v]) => [k, norm(v) === norm(s[k]) ? a[k] : v]),
  ) as F;
}
