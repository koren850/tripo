// The photos of the place form: the main one and the gallery. A photo is uploaded as soon as it is chosen, which can take
// longer than the form is open. One that arrives late goes into the form's draft, or into the same form if that is open
// again; an answer about a photo that was replaced meanwhile says nothing any more.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../data/store";
import { uploadPhoto } from "../../data/sync";
import { lang, t } from "../../i18n";
import { MAX_GALLERY } from "../../lib/places";
import { draftOf, keepDraft } from "./drafts";
import { formValues, type Values } from "./formValues";
import type { DraftState, Subject } from "./useFormDraft";

type Change = (values: Values) => Values;

/** By place (null: a new one), the last main photo that was chosen or taken away: an upload of an earlier one says nothing any
 *  more, also when the form was left and opened again since. */
const lastChoice = new Map<string | null, number>();
let choices = 0;
/** The form that is open now, for a photo that was still on its way when this same form was left before. */
let openNow: { id: string | null; change: (add: Change) => void } | null = null;

/** Why a photo didn't arrive, in words. */
function mainPhotoProblem(code?: string) {
  if (code === "too_large") return t("That photo is too large");
  if (code === "offline") return t("You’re offline. Add the photo later.");
  return t("Upload failed");
}
/** The same for a photo of the gallery. */
const galleryProblem = (code?: string) =>
  code === "offline" ? t("You’re offline. Add the photo later.") : t("Upload failed");

/** Choosing, uploading and removing the photos of the open form. The photos themselves are part of its values. */
export function usePhotoUploads({
  subject: { id, start },
  values,
  draft,
  setImg,
  setImgs,
  setUploading,
}: {
  subject: Subject;
  values: Values;
  draft: DraftState;
  setImg: (img: string) => void;
  setImgs: (change: string[] | ((imgs: string[]) => string[])) => void;
  setUploading: (change: (running: number) => number) => void;
}) {
  const [mainMessage, setMainMessage] = useState(values.img ? t("Has a photo") : t("No photo"));
  const [galleryMessage, setGalleryMessage] = useState("");
  const mainInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const gone = useRef(false); // the form was left
  const held = useRef(values);
  held.current = values;
  useEffect(() => {
    const me = (openNow = {
      id,
      change: (add: Change) => {
        const next = add(held.current);
        setImgs(next.imgs);
        if (next.img !== held.current.img) {
          setImg(next.img);
          setMainMessage(t("Photo uploaded ✓"));
        }
      },
    });
    return () => {
      gone.current = true;
      if (openNow === me) openNow = null;
    };
  }, []);

  /** A photo that has arrived after the form was left goes into its draft, or into the same form if that is open again.
   *  add null: the upload failed. false: this form is still there, and shows it itself. */
  const arrivedLate = (add: Change | null) => {
    if (!gone.current) return false;
    const { places, signedOut, deleted, toast } = useApp.getState();
    const place = id ? places.get(id) : start;
    const kept = draftOf<Values>(id);
    if (draft.settled.current || signedOut || deleted) return true; // thrown away, and the photo with it; or nothing of the trip may stay here
    if (!place) {
      toast(t("That place was deleted on another phone, so your change wasn’t saved."));
      return true;
    }
    if (add && openNow?.id === id) {
      openNow.change(add);
      return true;
    }
    // No draft, though there was one: saved or thrown away since. Those words don't come back: an edit gets the photo alone.
    if (!add || (!id && !kept && draft.typed.current)) {
      toast(t("Upload failed"));
      return true;
    }
    keepDraft(id, {
      start: kept?.start || place,
      values: add(kept?.values || formValues(place, id, lang())),
      lang: kept ? kept.lang : lang(),
    });
    toast(t("Kept as a draft"));
    return true;
  };

  /** Another main photo was chosen, or it was removed: the number of this choice. */
  const newChoice = () => {
    lastChoice.set(id, ++choices);
    return choices;
  };
  const onMainPhoto = async () => {
    const file = mainInput.current?.files?.[0];
    const choice = newChoice();
    if (mainInput.current) mainInput.current.value = ""; // so that the same photo can be chosen again
    if (!file) return;
    setMainMessage(t("Uploading…"));
    setUploading((running) => running + 1);
    try {
      const img = "asset:" + (await uploadPhoto(file));
      if (choice !== lastChoice.get(id) || arrivedLate((old) => ({ ...old, img }))) return;
      setImg(img);
      setMainMessage(t("Photo uploaded ✓"));
    } catch (e: any) {
      if (choice !== lastChoice.get(id) || arrivedLate(null)) return;
      setMainMessage(mainPhotoProblem(e?.code));
    } finally {
      setUploading((running) => running - 1);
    }
  };
  const removeMainPhoto = () => {
    newChoice();
    setImg("");
    setMainMessage(t("Photo removed (save to apply)"));
  };

  /** One after the other; the first that fails ends it. */
  const onGalleryPhotos = async () => {
    const files = [...(galleryInput.current?.files || [])].slice(0, MAX_GALLERY - values.imgs.length);
    if (galleryInput.current) galleryInput.current.value = "";
    setUploading((running) => running + 1);
    try {
      for (const [i, file] of files.entries()) {
        setGalleryMessage(t("Uploading {n} of {total}…", { n: String(i + 1), total: String(files.length) }));
        try {
          const photo = "asset:" + (await uploadPhoto(file));
          const withPhoto = (imgs: string[]) => [...imgs, photo].slice(0, MAX_GALLERY);
          if (!arrivedLate((old) => ({ ...old, imgs: withPhoto(old.imgs) }))) setImgs(withPhoto);
        } catch (e: any) {
          if (arrivedLate(null)) return;
          setGalleryMessage(galleryProblem(e?.code));
          return;
        }
      }
      setGalleryMessage("");
    } finally {
      setUploading((running) => running - 1);
    }
  };
  return { mainMessage, galleryMessage, mainInput, galleryInput, onMainPhoto, removeMainPhoto, onGalleryPhotos };
}
/** What PhotoFields needs of it. */
export type PhotoUploads = ReturnType<typeof usePhotoUploads>;
