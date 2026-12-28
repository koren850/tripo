// The browser cuts a pasted text at the end of a field's room (maxLength) without a word: say that something is missing.
import { useApp } from "../data/store";
import { t } from "../i18n";

export const watchPastes = () =>
  addEventListener("paste", (e) => {
    const field = e.target;
    if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) || field.maxLength < 0) return;
    const pasted = e.clipboardData?.getData("text/plain") || "";
    const replaced = (field.selectionEnd ?? 0) - (field.selectionStart ?? 0);
    if (field.value.length - replaced + pasted.trimEnd().length > field.maxLength)
      useApp.getState().toast(t("The text was too long for this field: its end is missing."));
  });
