// The photos of the place form: the main one and the gallery. A photo is uploaded as soon as it is chosen, which can take
// longer than the form is open. One that arrives late goes into the form's draft, or into the same form if that is open
// again; an answer about a photo that was replaced meanwhile says nothing any more.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../data/store";
import { uploadPhoto } from "../../data/sync";
import { t, textLang } from "../../i18n";
import { MAX_GALLERY } from "../../lib/places";
import { draftOf, keepDraft } from "./drafts";
import { formValues, languageOf, type Values } from "./formValues";
import type { DraftState, Subject } from "./useFormDraft";
import type { Change } from "./usePlaceValues";

type Add = (values: Values) => Values;

/** By place (null: a new one), the last main photo that was chosen or taken away: an upload of an earlier one says nothing any
 *  more, also when the form was left and opened again since. */
const lastChoice = new Map<string | null, number>();
let choices = 0;
/** The form that is open now, for a photo that was still on its way when this same form was left before. */
let openNow: { id: string | null; add: (add: Add) => void } | null = null;

/** What is said about a photo. failed: it didn't arrive. */
type Said = { text: string; failed?: boolean };
const NOTHING: Said = { text: "" };
/** Why a photo didn't arrive, in words. */
export function photoProblem(code?: string): Said {
  if (code === "too_large") return { text: t("That photo is too large"), failed: true };
  if (code === "unreadable") return { text: t("This photo can’t be opened here. Try a JPEG or PNG."), failed: true };
  if (code === "offline") return { text: t("You’re offline. Add the photo later."), failed: true };
  if (code === "quota")
    return {
      text: t("This trip has no space left. An owner can make room: Settings → Stats and storage."),
      failed: true,
    };
  return { text: t("Upload failed"), failed: true };
}

/** Choosing, uploading and removing the photos of the open form. The photos themselves are part of its values. */
export function usePhotoUploads({
  subject: { id, start },
  values,
  draft,
  change,
  setUploading,
}: {
  subject: Subject;
  values: Values;
  draft: DraftState;
  change: Change;
  setUploading: (change: (running: number) => number) => void;
}) {
  const [main, setMain] = useState<Said>(values.img ? NOTHING : { text: t("No photo") });
  const [gallery, setGallery] = useState(NOTHING);
  const [mainPreview, setMainPreview] = useState(""); // the photo just chosen, from this phone, until it is uploaded
  useEffect(() => () => URL.revokeObjectURL(mainPreview), [mainPreview]);
  const mainInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const gone = useRef(false); // the form was left
  const held = useRef(values);
  held.current = values;
  useEffect(() => {
    const me = (openNow = {
      id,
      add: (add: Add) => {
        const { img, imgs } = add(held.current);
        if (img !== held.current.img) setMain({ text: t("Photo uploaded ✓") });
        change({ img, imgs });
      },
    });
    return () => {
      gone.current = true;
      if (openNow === me) openNow = null;
    };
  }, []);

  /** A photo that has arrived after the form was left goes into its draft, or into the same form if that is open again.
   *  add null: the upload failed. false: this form is still there, and shows it itself. */
  const arrivedLate = (add: Add | null) => {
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
      openNow.add(add);
      return true;
    }
    // No draft, though there was one: saved or thrown away since. Those words don't come back: an edit gets the photo alone.
    if (!add || (!id && !kept && draft.typed.current)) {
      toast(t("Upload failed"));
      return true;
    }
    const language = kept ? kept.lang : textLang(languageOf(place));
    keepDraft(id, {
      start: kept?.start || place,
      values: add(kept?.values || formValues(place, id, textLang(languageOf(place)))),
      lang: language,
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
    setMain({ text: t("Uploading…") });
    setMainPreview(URL.createObjectURL(file));
    setUploading((running) => running + 1);
    try {
      const img = "asset:" + (await uploadPhoto(file));
      if (choice !== lastChoice.get(id) || arrivedLate((old) => ({ ...old, img }))) return;
      change({ img });
      setMainPreview("");
      setMain({ text: t("Photo uploaded ✓") });
    } catch (e: any) {
      if (choice !== lastChoice.get(id) || arrivedLate(null)) return;
      setMainPreview("");
      setMain(photoProblem(e?.code));
    } finally {
      setUploading((running) => running - 1);
    }
  };
  const removeMainPhoto = () => {
    newChoice();
    change({ img: "" });
    setMainPreview("");
    setMain({ text: start.img ? t("Photo removed (save to apply)") : t("No photo") });
  };

  /** One after the other; the first that fails ends it. */
  const onGalleryPhotos = async () => {
    const chosen = [...(galleryInput.current?.files || [])];
    const files = chosen.slice(0, MAX_GALLERY - values.imgs.length);
    const left = chosen.length - files.length;
    if (galleryInput.current) galleryInput.current.value = "";
    setUploading((running) => running + 1);
    try {
      for (const [i, file] of files.entries()) {
        setGallery({ text: t("Uploading {n} of {total}…", { n: String(i + 1), total: String(files.length) }) });
        try {
          const photo = "asset:" + (await uploadPhoto(file));
          const withPhoto = (imgs: string[]) => [...imgs, photo].slice(0, MAX_GALLERY);
          if (!arrivedLate((old) => ({ ...old, imgs: withPhoto(old.imgs) })))
            change((now) => ({ imgs: withPhoto(now.imgs) }));
        } catch (e: any) {
          if (arrivedLate(null)) return;
          setGallery(photoProblem(e?.code));
          return;
        }
      }
      setGallery(
        left > 0
          ? {
              text: t("No room for more than {max} photos here. Not added: {n}", { max: MAX_GALLERY, n: left }),
              failed: true,
            }
          : NOTHING,
      );
    } finally {
      setUploading((running) => running - 1);
    }
  };
  return {
    main,
    mainPreview,
    dropPreview: () => setMainPreview(""),
    mainInput,
    onMainPhoto,
    removeMainPhoto,
    gallery,
    galleryInput,
    onGalleryPhotos,
  };
}
/** What PhotoFields needs of it. */
export type PhotoUploads = ReturnType<typeof usePhotoUploads>;
