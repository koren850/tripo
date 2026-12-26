// Bring back a version from the history, with the same Undo bar that deleting a place has.
import { docOf } from "../../data/memory";
import { useApp } from "../../data/store";
import { db, fetchActivity, restoreEntry, type Entry } from "../../data/sync";
import { field, t } from "../../i18n";
import { byKeyboard } from "../detail/remove";
import { isMissing, rowOfVersion } from "./versions";

/** The row with this version of the document an entry is about. It may not be on the screen: older than the pages that are
 *  loaded, or left out by a filter. */
const findVersion = async (rows: Entry[], entry: Entry, version: number) =>
  rowOfVersion(rows, entry, version) ||
  rowOfVersion(await fetchActivity({ doc: entry.doc_id, limit: 20, imports: 1 }).catch(() => []), entry, version);

/** How to take a restore back, or null when that can't be done: the version from before is in no row any more. */
async function wayBack(entry: Entry, rows: Entry[]): Promise<(() => Promise<unknown>) | null> {
  const { col, doc_id } = entry;
  const now = docOf(col, doc_id);
  if (isMissing(now)) return col === "places" ? async () => db.deletePlace(doc_id) : null;
  const before = await findVersion(rows, entry, now!.version);
  return before ? () => restoreEntry(before.id) : null;
}

/** Take it back, unless someone has changed it since: their change stays. */
async function undo({ col, doc_id }: Entry, name: string, version: number, goBack: () => Promise<unknown>) {
  const { toast } = useApp.getState();
  // The button that was pressed goes with the bar: with the keyboard one goes on from the top of the screen.
  if (byKeyboard()) document.getElementById("back")?.focus();
  useApp.setState({ undo: null });
  if ((docOf(col, doc_id)?.version ?? 0) > version) {
    toast(t("{name} was changed again meanwhile, so it stays as it is", { name }));
    return;
  }
  try {
    await goBack();
    toast(t("{name} is as it was before", { name }));
  } catch {
    toast(t("That didn’t work. Try again."));
  }
}

/** Put the version of a row back. name: of what it is about, as it is called now. rows: the history on the screen. */
export async function bringBack(entry: Entry, name: string, rows: Entry[]) {
  const { toast } = useApp.getState();
  const byKey = byKeyboard();
  const before = docOf(entry.col, entry.doc_id);
  const wasMissing = isMissing(before);
  try {
    const goBack = await wayBack(entry, rows);
    const { action, version, data } = await restoreEntry(entry.id);
    if (action === "none") {
      toast(t("{name} is like that already", { name }));
      return;
    }
    // It may have had another name then.
    const restored = (entry.col === "places" && field(data, "name")) || name;
    const text = wasMissing
      ? t("Brought back {name}", { name: restored })
      : t("Restored {name} to that version", { name: restored });
    // More than one version further: someone else's change, not here yet, came first. Undo would take that back too.
    const isNext = !before || version === before.version + 1;
    if (goBack && isNext) useApp.setState({ undo: { text, byKey, run: () => undo(entry, name, version, goBack) } });
    else toast(text);
  } catch {
    toast(t("Couldn’t restore"));
  }
}

/** Undo the newest change of something: the version before it comes back. */
export async function undoChange(entry: Entry, name: string, rows: Entry[]) {
  const before = await findVersion(rows, entry, entry.version! - 1);
  if (before) await bringBack(before, name, rows);
  else useApp.getState().toast(t("Couldn’t restore"));
}
