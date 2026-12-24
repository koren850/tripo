// The photos in the place form: the main one, and the gallery (not for a stay). Uploading them is in usePhotoUploads.ts.
import { useT } from "../../i18n";
import { MAX_GALLERY, blobUrl } from "../../lib/places";
import type { PhotoUploads } from "./usePhotoUploads";

/** The main photo of a place. */
export function MainPhotoField({ hasPhoto, photos }: { hasPhoto: boolean; photos: PhotoUploads }) {
  const t = useT();
  return (
    <label>
      {t("Photo")}
      <div className="row" id="f-photo-row">
        <span className="small" id="f-photo">
          {photos.mainMessage}
        </span>
        <button type="button" className="btn" onClick={() => photos.mainInput.current?.click()}>
          {t("Upload photo")}
        </button>
        {hasPhoto && (
          <button type="button" className="btn" onClick={photos.removeMainPhoto}>
            {t("Remove")}
          </button>
        )}
        <input ref={photos.mainInput} type="file" accept="image/*" hidden onChange={photos.onMainPhoto} />
      </div>
    </label>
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
  return (
    <div className="field" id="f-gallery">
      <span>
        {t("More photos")} <span className="small">{t("(what it offers: inside, a dish, the view)")}</span>
      </span>
      <div className="galedit">
        {imgs.map((img, i) => (
          <span key={img} className="galthumb">
            <img src={blobUrl(img, true)} alt="" loading="lazy" />
            <button
              type="button"
              aria-label={t("Remove")}
              onClick={() => setImgs((list) => list.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </span>
        ))}
        {imgs.length < MAX_GALLERY && (
          <button type="button" className="btn" id="f-gal-add" onClick={() => photos.galleryInput.current?.click()}>
            + {t("Add photos")}
          </button>
        )}
      </div>
      {photos.galleryMessage && <span className="small">{photos.galleryMessage}</span>}
      <input ref={photos.galleryInput} type="file" accept="image/*" multiple hidden onChange={photos.onGalleryPhotos} />
    </div>
  );
}
