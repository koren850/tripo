// Adding a photo from a place's page (Gallery.tsx): it is uploaded and saved at once, with an Undo, also when the page was
// left meanwhile. Making it smaller, without what the camera noted, and sending it is data/media.ts, as for the form.
import { create } from "zustand";
import { useApp } from "../../data/store";
import { closedNow, db, uploadPhoto } from "../../data/sync";
import { t } from "../../i18n";
import { holdDraft } from "../../lib/editing";
import { focusNext } from "../../lib/focus";
import { MAX_GALLERY, galleryOf, isStay, type Place } from "../../lib/places";
import { photoProblem } from "../add/usePhotoUploads";

/** What goes on with a photo that was chosen. preview: it, from this phone, while it is on its way. */
type Adding = { text: string; failed?: boolean; preview?: string };
/** By place. */
export const useAdding = create<Record<string, Adding | undefined>>(() => ({}));
const say = (id: string, adding?: Adding) => useAdding.setState({ [id]: adding });
/** Forget what went wrong. */
export const forgetProblem = (id: string) => {
  if (useAdding.getState()[id]?.failed) say(id);
};
/** The photo that was added last, until the gallery has shown it. */
export const added = { photo: "" };

/** Where one more photo of this place goes. null: it has all it can have. (The form of a stay has only the main one.) */
export const roomFor = (p: Place): "img" | "imgs" | null => {
  if (!p.img) return "img";
  return !isStay(p) && galleryOf(p).length < MAX_GALLERY ? "imgs" : null;
};

/** Whether a photo can be sent now; else it is said why not. Asked before the phone's own list of photos opens. */
export function mayAddNow(id: string) {
  const now = useAdding.getState()[id];
  if ((now && !now.failed) || closedNow()) return false;
  say(id, navigator.onLine ? undefined : photoProblem("offline"));
  return navigator.onLine;
}

/** Upload this photo and give it to the place. */
export async function addPhoto(id: string, file: File) {
  const preview = URL.createObjectURL(file);
  const release = holdDraft(); // (a new version of the app waits for it)
  let photo = "";
  say(id, { text: t("Uploading…"), preview });
  try {
    photo = `asset:${await uploadPhoto(file)}`;
    say(id);
  } catch (e: any) {
    say(id, photoProblem(e?.code));
  } finally {
    URL.revokeObjectURL(preview);
    release();
    useApp.setState({}); // (tells who waits)
  }
  const { places, signedOut, deleted, toast } = useApp.getState();
  if (!photo || signedOut || deleted) return;
  const place = places.get(id); // as it is now: someone else may have added one too
  if (!place) {
    toast(t("That place was deleted on another phone, so your change wasn’t saved."));
    return;
  }
  const room = roomFor(place);
  if (!room) {
    say(id, photoProblem());
    return;
  }
  added.photo = photo;
  if (!db.patchPlace(id, room === "img" ? { img: photo } : { $add: { imgs: [photo] } })) return; // not allowed any more, and said so
  useApp.setState({ undo: { text: t("Photo added"), byKey: false, inPlace: true, run: () => takeBack(id, photo) } });
  // The button that was pressed may have gone with the first photo.
  if (isOpen(id)) focusNext(".gpic[tabindex='0']");
}
const isOpen = (id: string) => useApp.getState().view === "detail" && useApp.getState().sel === id;

/** Undo: only this photo goes, wherever it is by now. */
function takeBack(id: string, photo: string) {
  useApp.setState({ undo: null });
  const place = useApp.getState().places.get(id);
  if (!place) return;
  db.patchPlace(id, place.img === photo ? { img: null } : { $remove: { imgs: [photo] } });
  if (isOpen(id)) focusNext("#addPhoto");
}
