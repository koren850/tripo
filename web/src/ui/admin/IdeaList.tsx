// The search ideas in the category editor: each an emoji and a word.
import { useT } from "../../i18n";
import { MOST, addTo, removeAt, type Edit, type Idea, type SectionProps } from "./categoryDraft";
import { RemoveButton } from "./RemoveButton";

function IdeaRow({
  idea: [emoji, word],
  onEdit,
  onRemove,
}: {
  idea: Idea;
  onEdit: (edit: Edit<Idea>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="onerow">
      <input
        className="emojiin"
        value={emoji}
        maxLength={8}
        aria-label={t("Emoji")}
        onChange={(e) =>
          onEdit((copy) => {
            copy[0] = e.target.value;
          })
        }
      />
      <input
        value={word}
        dir="auto"
        maxLength={30}
        aria-label={t("Word")}
        onChange={(e) =>
          onEdit((copy) => {
            copy[1] = e.target.value;
          })
        }
      />
      <RemoveButton name={word} onRemove={onRemove} />
    </div>
  );
}

/** Settings → Categories and filters → Search ideas. */
export function IdeaList({ draft, change }: SectionProps) {
  const t = useT();
  return (
    <section>
      <h3>{t("Search ideas")}</h3>
      <p className="small">{t("Shown under an empty search box (only those that find something).")}</p>
      {draft.ideas.map((idea, i) => (
        <IdeaRow
          key={i}
          idea={idea}
          onEdit={(edit) => change((copy) => edit(copy.ideas[i]))}
          onRemove={() => change((copy) => removeAt(copy.ideas, i))}
        />
      ))}
      {draft.ideas.length < MOST.ideas && (
        <button type="button" className="btn" onClick={() => change((copy) => addTo(copy.ideas, ["🔎", ""]))}>
          + {t("Idea")}
        </button>
      )}
    </section>
  );
}
