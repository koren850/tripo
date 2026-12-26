// What can be done with one trip, behind its ⋯ button on the home screen: its owner's settings, copy and export; and for
// the host joining it, archiving, a way back in for its owner, and deleting.
import { useState, type CSSProperties } from "react";
import { isWide } from "../../lib/layout";
import { useT } from "../../i18n";
import { Icon, type IconName } from "../icons";
import { OwnerRecovery, hostKeys, sure } from "../people";
import { Dialog } from "../people/sure";
import { useWork } from "../people/ui";
import { TRASH_DAYS, site } from "./api";
import { nameOf } from "./cards";
import { DeleteTrip } from "./DeleteTrip";
import { ExportTrip } from "./ExportTrip";
import type { HomeItem } from "./useTrips";

/** Does `work`, says `done` or what went wrong, and loads the lists again. True when it worked. */
export type Act = (work: () => Promise<unknown>, done: string) => Promise<boolean>;

/** Where the menu stands on a computer: below its ⋯ button, or above it when there is no room. On a phone it is a dialog. */
function besideButton(id: string): CSSProperties | undefined {
  const button = document.querySelector(`[data-trip="${id}"] .tmore`);
  if (!button || !isWide()) return undefined;
  const { top, bottom, left, right } = button.getBoundingClientRect();
  const across =
    document.documentElement.dir === "rtl"
      ? { left: Math.max(8, left), right: "auto" }
      : { right: Math.max(8, document.documentElement.clientWidth - right), left: "auto" };
  return innerHeight - bottom > ROOM
    ? { ...across, top: bottom + 4, bottom: "auto" }
    : { ...across, bottom: innerHeight - top + 4, top: "auto" };
}
const ROOM = 380; // the height of the longest menu, about

/** Everything this person may do with the trip, in a dialog. inPage: as a list in the admin's page about the trip instead;
 *  only what needs an answer first opens a dialog then. */
export function TripActions({
  trip,
  isHost,
  inPage,
  onClose: onDone,
  go,
  act,
}: {
  trip: HomeItem;
  isHost: boolean;
  inPage?: boolean;
  onClose: () => void;
  go: (hash: string) => void;
  act: Act;
}) {
  const t = useT();
  const [open, setOpen] = useState<"export" | "delete" | "owner" | null>(null);
  const { busy, run } = useWork();
  const [at] = useState(() => besideButton(trip.id));
  const onClose = () => {
    setOpen(null);
    onDone();
  };
  const owner = trip.role === "owner" && !trip.elsewhere;
  const name = nameOf(trip);
  const close = (
    <button type="button" className="btn dlgclose" onClick={onClose}>
      {t("Close")}
    </button>
  );
  /** What needs an answer first. */
  const asking = () => {
    if (open === "delete")
      return (
        <Dialog title={t("Delete “{title}”?", { title: name })} step={open} onClose={onClose}>
          <DeleteTrip
            trip={{ id: trip.id, slug: trip.slug, name, mayExport: owner }}
            days={TRASH_DAYS}
            onCancel={onClose}
            onDelete={async () => {
              await sure(hostKeys, () => site.remove(trip.id));
              await act(async () => {}, t("“{title}” is deleted", { title: name }));
              onClose();
            }}
          />
        </Dialog>
      );
    if (open === "export")
      return (
        <Dialog title={t("Export “{title}”", { title: name })} step={open} onClose={onClose}>
          <ExportTrip trip={trip} />
          {close}
        </Dialog>
      );
    if (open === "owner")
      return (
        <Dialog title={name} step={open} onClose={onClose}>
          <OwnerRecovery trip={{ id: trip.id, name }} me={trip.elsewhere ? undefined : trip.person} onClose={onClose} />
        </Dialog>
      );
    return null;
  };
  if (open && !inPage) return asking();
  /** key: for two that take each other's place, so that the focus stays. */
  const row = (icon: IconName, text: string, onClick: () => void, cls = "", key = icon as string) => (
    <li key={key}>
      <button type="button" className={cls} disabled={busy} onClick={onClick}>
        <Icon n={icon} size={20} />
        {text}
      </button>
    </li>
  );
  const setStatus = async (to: "active" | "archived", done: string) => {
    const worked = await run(() => act(() => site.setStatus(trip.id, to), done));
    if (worked) onClose();
  };
  const archived = trip.status === "archived";
  const list = (
    <ul className={`tmenu${inPage ? " panel" : ""}`}>
      {trip.elsewhere && isHost && (
        <li>
          <a href={`/#join/${trip.id}`} onClick={onClose}>
            <Icon n="people" size={20} />
            {t("Join the trip")}
          </a>
        </li>
      )}
      {owner && trip.slug && (
        <li>
          <a href={`/${trip.slug}/#settings`}>
            <Icon n="gear" size={20} />
            {t("Settings")}
          </a>
        </li>
      )}
      {owner &&
        isHost &&
        trip.status !== "unavailable" &&
        row("copy", t("Copy as a new trip"), () => {
          onClose();
          go(`copy/${trip.id}`);
        })}
      {owner && row("bag", t("Export as a file"), () => setOpen("export"))}
      {isHost &&
        archived &&
        row("undo", t("Make it active again"), () =>
          setStatus("active", t("“{title}” is active again", { title: name })),
        )}
      {isHost &&
        !archived &&
        row("clock", t("Archive: keep it, change nothing"), () =>
          setStatus("archived", t("“{title}” is archived", { title: name })),
        )}
      {isHost && row("home", t("Let the owner back in"), () => setOpen("owner"))}
      {isHost && row("trash", t("Delete…"), () => setOpen("delete"), "bad")}
    </ul>
  );
  if (inPage)
    return (
      <>
        {list}
        {asking()}
      </>
    );
  return (
    <Dialog title={name} step={open} at={at} onClose={onClose}>
      {list}
      {close}
    </Dialog>
  );
}
