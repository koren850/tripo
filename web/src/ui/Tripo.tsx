// Tripo, the mascot, on the pages where there is no map yet and where there is nothing to show. Decoration only: the words
// beside it say everything.
import { BRAND } from "../../../lib/brand.js";

/** Tripo, beside a message. */
export const Tripo = ({ big }: { big?: boolean }) => (
  <img className="tripo" src="/tripo.svg" alt="" width={big ? 120 : 72} height={big ? 120 : 72} draggable={false} />
);

/** The logo: Tripo and the name, for the top of a page. The name is a picture of its own (static/word.svg) that takes the
 *  colour of the text around it, so it fits light and dark. The same marks are in worker/home-page.js. */
export const Logo = () => (
  <svg className="logo" viewBox="0 0 1130 310" role="img" aria-label={BRAND.name}>
    <image href="/tripo.svg" x="-6" y="-6" width="328" height="328" />
    <use href="/word.svg#word" />
  </svg>
);
