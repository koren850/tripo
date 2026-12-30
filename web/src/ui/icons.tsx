// The app's icons (inline SVG).
import { catSvg } from "../lib/places";
// Fixed, app-defined SVG markup only (never data from the database).
const P = {
  filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
  locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/>',
  nav: '<path d="M3 11l18-8-8 18-2-8z"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  plane: '<path d="M2.5 19h19M3 13l7 2 9-7a2 2 0 0 1 2.5 3L12 18H5z"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  bag: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>', // a cog (shape from Lucide, ISC)
  pin: '<path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  share: '<path d="M12 15V4M8 7.5L12 3.5l4 4M6 11H5v9h14v-9h-1"/>',
  heart: '<path d="M12 20s-8-5-8-11a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z"/>',
  comment: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  people:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  spark: '<path d="M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9zM18.5 3v4M16.5 5h4M18.5 16v4M16.5 18h4"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  leaf: '<path d="M5.5 17.5C3 9 9 4 20 4c.5 10-4 16-11 15.5a6 6 0 0 1-3.5-2zM4 21c2-5 5.5-8.5 10-11"/>',
  umbrella: '<path d="M12 3v1.5M3 13a9 8.5 0 0 1 18 0zM12 13v5.5a2 2 0 0 0 4 0"/>',
  quiet: '<path d="M5 9.5v5h3.5L13 18.5v-13L8.5 9.5zM17 10l4 4M21 10l-4 4"/>',
  tag: '<path d="M4 5v6.5L12.5 20l7.5-7.5L11.5 4H5a1 1 0 0 0-1 1z"/><path d="M8 8h.01"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};
/** The icons of the app itself. */
export type IconName = keyof typeof P;
/** One of them. It is decoration: the button needs a text of its own. solid: filled, as the star and the heart are when they
 *  say yes. */
export const Icon = ({ n, size, sw = 2, solid }: { n: IconName; size?: number; sw?: number; solid?: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width={size && `${size / 16}rem`} // (they grow with the letters)
    height={size && `${size / 16}rem`}
    fill={solid ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth={sw}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: P[n] }}
  />
);
/** For a button that shows only an icon: its name, for a screen reader, and beside the mouse. */
export const named = (name: string) => ({ "aria-label": name, title: name });
/** The icon of a category. */
export const CatIcon = ({ c }: { c?: string }) => (
  <span className="ci" aria-hidden="true" dangerouslySetInnerHTML={{ __html: catSvg(c) }} />
);
