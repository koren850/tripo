// Deleting a place from its page or its form: back to the list, with an Undo for a moment (Undo.tsx shows it).
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { t } from "../../i18n";

/** The focus was on something that is gone now: on to the list's heading. */
export const toHeading = () => document.getElementById("listTitle")?.focus({ preventScroll: true });
/** …or to this place's card, as soon as it is there. */
async function toCard(id: string, show: boolean) {
  for (let i = 0; i < 30; i++) {
    if (document.activeElement && document.activeElement !== document.body) return; // the person has gone on
    const card = document.querySelector<HTMLElement>(`#scroll [data-id="${CSS.escape(id)}"]`);
    if (card) {
      card.focus({ preventScroll: !show });
      return;
    }
    await new Promise(requestAnimationFrame);
  }
  toHeading(); // it isn't in this list (another category, or folded among the done ones)
}
/** Whether the keyboard was used last, not a finger or mouse. */
export const byKeyboard = () => !!document.activeElement?.matches(":focus-visible");

/** false: not allowed now, and said so; nothing has changed. */
export function removePlace(id: string, fullName: string): boolean {
  const name = fullName.length > 60 ? `${fullName.slice(0, 58).trim()}…` : fullName;
  const s = useApp.getState();
  const place = s.places.get(id);
  const byKey = byKeyboard();
  if (!place) return false;
  db.deletePlace(id);
  if (useApp.getState().places.has(id)) return false; // (an archived trip)
  useApp.setState({
    view: "list",
    sel: null,
    picking: null,
    snap: s.view === "form" ? s.formSnap : s.snap,
    undo: {
      text: t("Deleted {name}", { name }),
      byKey,
      run: async () => {
        const show = byKeyboard();
        useApp.setState({ undo: null });
        if (await db.undoDelete(id, place)) s.toast(t("{name} is back", { name }));
        await toCard(id, show);
      },
    },
  });
  return true;
}
