// Keeping what is typed in the place form: with every change on this phone (drafts.ts), until it is saved or thrown away.
import { useEffect, useRef, type RefObject } from "react";
import { useApp } from "../../data/store";
import { t } from "../../i18n";
import type { Place } from "../../lib/places";
import { useUnsaved } from "../../lib/unsaved";
import { draftOf, keepDraft } from "./drafts";
import { hasTyped, type Values } from "./formValues";

/** The place that the form is about. id null: a new one. start: as it was when the edit began. language: of the form's texts. */
export type Subject = { id: string | null; start: Place; language: string };
/** What the photo uploads have to know of the draft, also after the form was left. */
export type DraftState = {
  /** Saved, deleted or thrown away: there is nothing to keep any more. */
  settled: RefObject<boolean>;
  /** Whether the form held something that was typed (when it was left, or now). */
  typed: RefObject<boolean>;
};

/** Keep the form's values as a draft. busy: something is on its way (a photo), so Escape must not close the form either.
 *  whenGone: what to do when the place was deleted and took this form with it; else it is only said. */
export function useFormDraft(
  { id, start, language }: Subject,
  values: Values,
  opened: Values,
  busy: boolean,
  whenGone?: () => void,
) {
  const dirty = hasTyped(values, opened, id);
  const settled = useRef(false);
  const typed = useRef(dirty);
  typed.current = dirty;
  useUnsaved(busy || dirty); // Escape alone doesn't close it
  const content = JSON.stringify(values);
  useEffect(() => {
    if (!settled.current && (dirty || draftOf(id))) keepDraft(id, dirty ? { start, values, lang: language } : null);
  }, [content]);
  useEffect(
    () => () => {
      const { places, signedOut, deleted, toast } = useApp.getState();
      if (!typed.current || settled.current || signedOut || deleted) return;
      const isGone = !!id && !places.has(id);
      if (isGone && whenGone) return whenGone();
      toast(
        isGone
          ? t("That place was deleted on another phone, so your change wasn’t saved.") // (its draft can't be opened)
          : t("Kept as a draft"),
      );
    },
    [],
  );
  const state: DraftState = { settled, typed };
  /** Saved, deleted or thrown away: nothing to keep any more. */
  const settle = () => {
    settled.current = true;
    keepDraft(id, null);
  };
  return { dirty, state, settle };
}
