// Three questions about work that isn't saved yet. They have different answers:
// - Must a reload of the page wait? Whenever a form is open or something runs that the reload would break off: here.
// - Would Escape lose it? When the open form was changed: escapeWouldLoseWork in lib/unsaved.ts.
// - Must leaving the screen ask first? When what was typed is kept nowhere: useAsks in lib/unsaved.ts.
let held = 0;
/** Whether loading the page again now would lose something. A new version of the app waits for that (sw-register.ts). */
export const reloadWouldLoseWork = () => held > 0 || !!document.querySelector("#app form, #bt");
/** The same, by the name that other files use. */
export const editing = reloadWouldLoseWork;
/** Say that something is under way that a reload would lose: a form without a <form>, an import, a save of the map. Call
 *  the answer when it is over. */
export const holdDraft = () => {
  held++;
  return () => {
    held--;
  };
};
