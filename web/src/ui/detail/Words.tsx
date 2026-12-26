// What people wrote (notes, tips, the trip info), as they wrote it: line by line, with its web addresses and phone numbers as
// links (lib/text-links.js finds them). Never as HTML.
import { linesOf, linkParts } from "../../../../lib/text-links.js";

/** One line. */
export const Linked = ({ line }: { line: string }) => (
  <>
    {linkParts(line).map(({ text, href }, i) => {
      if (!href) return text;
      if (href.startsWith("tel:"))
        return (
          <a key={i} className="tel" href={href}>
            <bdi>{text}</bdi>
          </a>
        );
      return (
        <a key={i} className="weblink" dir="ltr" href={href} target="_blank" rel="noopener noreferrer">
          {text}
        </a>
      );
    })}
  </>
);

/** All of it, a paragraph for each line: each may be in another language, and run in its own direction. */
export const Words = ({ text }: { text: string }) => (
  <>
    {linesOf(text).map(({ line, gap }, i) => (
      <p key={i} dir="auto" className={gap ? "gap" : undefined}>
        <Linked line={line} />
      </p>
    ))}
  </>
);
