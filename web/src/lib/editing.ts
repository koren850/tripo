// Whether something typed would be lost if the page were loaded again now: a new version of the app waits for that.
let drafts = 0;
/** A form is open (places, the brief, the settings), or a screen without one holds unsaved changes (useDraft in data/store.ts). */
export const editing = () => drafts > 0 || !!document.querySelector("#app form, #bt");
/** Say that something unsaved is open. Call the answer when it isn't any more. */
export const holdDraft = () => {
  drafts++;
  return () => {
    drafts--;
  };
};
