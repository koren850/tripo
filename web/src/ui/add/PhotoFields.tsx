// The photos in the place form: the main one, and the gallery (not for a stay). Uploading them is in usePhotoUploads.ts.
import { useRef } from "react";
import { useT } from "../../i18n";
import { Icon, named } from "../icons";
import { MAX_GALLERY, blobUrl } from "../../lib/places";
import { Progress } from "./parts";
import type { PhotoUploads } from "./usePhotoUploads";

/** The main photo of a place. img: the one it has, "" for none. */
export function MainPhotoField({ img, photos }: { img: string; photos: PhotoUploads }) {
  const t = useT();
  const upload = useRef<HTMLButtonElement>(null);
  const shown = photos.mainPreview || (img && blobUrl(img, true));
  return (
    <div className="lbl" role="group" aria-labelledby="f-photo-title">
      <span id="f-photo-title">{t("Photo")}</span>
      <div className="row photorow" id="f-photo-row">
        {shown && (
          <span className="galthumb">
            {/* (a file that isn't a picture shows nothing: the upload says what is wrong with it) */}
            <img key={shown} src={shown} alt={t("Has a photo")} onError={photos.dropPreview} />
          </span>
        )}
        <button type="button" className="btn" ref={upload} onClick={() => photos.mainInput.current?.click()}>
          {shown ? t("Replace") : t("Upload photo")}
        </button>
        {shown && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              photos.removeMainPhoto();
              upload.current?.focus(); // this button goes away with the photo
            }}
          >
            {t("Remove")}
          </button>
        )}
        <Progress id="f-photo" text={photos.main.text} failed={photos.main.failed} />
        <input ref={photos.mainInput} type="file" accept="image/*" hidden onChange={photos.onMainPhoto} />
      </div>
    </div>
  );
}

/** More photos of a place. imgs: the gallery so far. */
export function GalleryField({
  imgs,
  setImgs,
  photos,
}: {
  imgs: string[];
  setImgs: (change: (imgs: string[]) => string[]) => void;
  photos: PhotoUploads;
}) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  /** The button that was pressed goes away with its photo: on to the next one, or to "Add photos". */
  const remove = (at: number) => {
    setImgs((all) => all.filter((_, j) => j !== at));
    requestAnimationFrame(() => {
      const buttons = list.current?.querySelectorAll("button");
      buttons?.[Math.min(at, buttons.length - 1)]?.focus();
    });
  };
  return (
    <div className="lbl" id="f-gallery" role="group" aria-labelledby="f-gallery-title">
      <span id="f-gallery-title">
        {t("More photos")} <span className="small">{t("(what it offers: inside, a dish, the view)")}</span>
      </span>
      <div className="galedit" ref={list}>
        {imgs.map((img, i) => (
          <span key={img} className="galthumb">
            <img src={blobUrl(img, true)} alt="" loading="lazy" />
            <button type="button" {...named(t("Remove"))} onClick={() => remove(i)}>
              <Icon n="close" size={12} sw={3} />
            </button>
          </span>
        ))}
        {imgs.length < MAX_GALLERY && (
          <button type="button" className="btn" id="f-gal-add" onClick={() => photos.galleryInput.current?.click()}>
            + {t("Add photos")}
          </button>
        )}
      </div>
      <Progress id="f-gallery-msg" text={photos.gallery.text} failed={photos.gallery.failed} />
      <input ref={photos.galleryInput} type="file" accept="image/*" multiple hidden onChange={photos.onGalleryPhotos} />
    </div>
  );
}
