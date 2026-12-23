// Deleting a place from its page or its form: back to the list, with an Undo for a moment (App shows it).
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { t } from "../../i18n";

export function removePlace(id: string, fullName: string) {
  const name = fullName.length > 60 ? `${fullName.slice(0, 58).trim()}…` : fullName;
  const s = useApp.getState();
  db.deletePlace(id);
  if (useApp.getState().places.has(id)) return; // refused (an archived trip), and said so
  useApp.setState({
    view: "list", sel: null, picking: null,
    undo: { text: t("Deleted {name}", { name }), run: async () => {
      const back = await db.undoDelete(id);
      s.toast(back ? t("{name} is back", { name }) : t("Couldn’t undo that. The history can bring it back."));
    } },
  });
}
