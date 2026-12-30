// What needs the admin, in words, and with a way to do something about it. What counts as that: attention.ts.
import { useState, type ReactNode } from "react";
import { t as tt, tk, tn, useT } from "../../../i18n";
import { withNames } from "../../people/ui";
import { megabytes } from "../../admin/numbers";
import { site } from "../api";
import { nameOf } from "../cards";
import type { Act } from "../TripActions";
import type { Matter } from "./attention";
import { pageOf } from "./parts";

/** What a matter says. */
function said(matter: Matter): ReactNode {
  if (matter.kind === "onePasskey")
    return tt("You have one passkey. Add another on a second device, so that losing one doesn’t lock you out.");
  if (matter.kind === "storage")
    return tt(
      "All trips together store {size}. Cloudflare’s free plan has room for 5 GB: make room in the largest trips, or change to its paid plan.",
      { size: megabytes(matter.n) },
    );
  const names = { title: nameOf(matter.trip) };
  switch (matter.kind) {
    case "unreachable":
      return withNames(
        tt("“{title}” can’t be reached right now. Its data is safe; look again in a few minutes."),
        names,
      );
    case "noOwner":
      return withNames(
        tt("Nobody in “{title}” can manage it: no owner has a passkey, and no invitation waits."),
        names,
      );
    case "importing":
      return withNames(
        tt("An import into “{title}” has not finished. Until then nobody can change anything there."),
        names,
      );
    case "full":
      return withNames(tt("“{title}” is {n}% full.", { n: matter.n }), names);
    case "refused":
      return withNames(
        tn(
          matter.n,
          "{n} device was refused in “{title}” this week: someone has as many as they may.",
          "{n} devices were refused in “{title}” this week: someone has as many as they may.",
        ),
        names,
      );
    case "deleted":
      return withNames(tt("Someone deleted {n} places in “{title}” in the last days.", { n: matter.n }), names);
    case "outside":
      return withNames(
        tn(
          matter.n,
          "{n} person can’t open “{title}”: no device is signed in, and no invitation waits.",
          "{n} people can’t open “{title}”: no device is signed in, and no invitation waits.",
        ),
        names,
      );
    case "erased":
      return withNames(
        matter.n
          ? tn(matter.n, "“{title}” is erased for good in {n} day.", "“{title}” is erased for good in {n} days.")
          : tt("“{title}” is being erased."),
        names,
      );
    case "over":
      return withNames(tt("“{title}” is long over. Archived, everyone can still look at it."), names);
  }
}

/** What to do about it, on the page of the trip. */
const HELPS: Partial<Record<Matter["kind"], string>> = {
  noOwner: tk("“Let the owner back in”, further down, makes a new invitation."),
  importing: tk("An owner can finish or cancel it in the trip’s settings."),
  full: tk("In the trip’s settings, “Make room…” removes old versions and what was deleted."),
  deleted: tk("Open the trip: its history shows who it was, and “Undo many changes” brings them back."),
  outside: tk("Among its people you can send a new invitation."),
  refused: tk("Among its people you can sign out an old device, or allow more of them."),
};

/** What helps, for this trip. The admin's own one has no owner until they make their passkey. */
const helpFor = (matter: Matter) =>
  matter.kind === "noOwner" && !matter.trip.elsewhere
    ? tk("Open the trip and create your passkey: then you’re its owner.")
    : HELPS[matter.kind];

/** One thing to look at, with a way to do something about it. here: on the page of the trip, where a link to it would lead
 *  nowhere: it says what helps instead. */
export function MatterLine({ matter, act, here }: { matter: Matter; act: Act; here?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { kind } = matter;
  if (kind === "onePasskey")
    return (
      <li className={`m-${kind}`}>
        <span>{said(matter)}</span>
        <a className="btn small-btn" href="/#host/access">
          {t("Add a passkey…")}
        </a>
      </li>
    );
  if (kind === "storage")
    return (
      <li className={`m-${kind}`}>
        <span>{said(matter)}</span>
        <a className="btn small-btn" href="/#host/trips">
          {t("All trips")}
        </a>
      </li>
    );
  const { trip } = matter;
  const name = nameOf(trip);
  const help = helpFor(matter);
  return (
    <li className={`m-${kind}`}>
      <span>
        {said(matter)}
        {here && help && <small>{t(help)}</small>}
      </span>
      {kind === "over" ? (
        <button
          type="button"
          className="btn small-btn"
          aria-label={t("Archive {name}", { name })}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await act(() => site.setStatus(trip.id, "archived"), t("“{title}” is archived", { title: name }));
            setBusy(false);
          }}
        >
          {t("Archive")}
        </button>
      ) : here ? null : (
        <a className="btn small-btn" href={pageOf(trip.id)} aria-label={t("Have a look: {name}", { name })}>
          {t("Have a look")}
        </a>
      )}
    </li>
  );
}
