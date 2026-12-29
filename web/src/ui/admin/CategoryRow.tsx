// One category in the category editor: a button with its icon and name that opens it, the arrows that move it, and, when it
// is open, its name, colour, icon and sub-categories.
import { useId } from "react";
import { isEmoji, type Sub } from "../../../../lib/shared.ts";
import { lang, t as tt, tn, useT } from "../../i18n";
import { ICON_KEYS, iconSvg } from "../../lib/places";
import { removeAt, type Category, type Edit } from "./categoryDraft";
import { ICON_NAMES } from "./iconNames";
import { RemoveButton } from "./RemoveButton";
import { Icon, named } from "../icons";

const MOST_SUBS = 20;

/** The drawings, or any emoji. label: the id of the group's name. */
function IconPicker({ icon, label, onPick }: { icon: string; label: string; onPick: (icon: string) => void }) {
  const t = useT();
  return (
    <div className="icongrid" role="group" aria-labelledby={label}>
      {ICON_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          {...named(t(ICON_NAMES[key] || key))}
          aria-pressed={icon === key}
          onClick={() => onPick(key)}
          dangerouslySetInnerHTML={{ __html: iconSvg(key) }}
        />
      ))}
      <input
        className="emojiin"
        aria-label={t("Or an emoji")}
        placeholder={t("or 🙂")}
        maxLength={8}
        value={isEmoji(icon) ? icon : ""}
        onChange={(e) => {
          const typed = e.target.value.trim();
          if (isEmoji(typed)) onPick(typed);
        }}
      />
    </div>
  );
}

/** One sub-category: its name, and whether it is indoors when that differs from its category. shownAs: its name in the
 *  person's language, when that is another one. */
function SubRow({
  sub,
  shownAs,
  onEdit,
  onRemove,
}: {
  sub: Sub;
  shownAs: string;
  onEdit: (edit: (sub: Sub) => Sub) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [, name, indoors] = sub;
  return (
    <div className="subrow">
      <div className="onerow">
        <input
          value={name}
          dir="auto"
          maxLength={40}
          aria-label={t("Name of the sub-category")}
          onChange={(e) => {
            const typed = e.target.value;
            onEdit(([key, , ...rest]) => [key, typed, ...rest] as Sub);
          }}
        />
        <RemoveButton name={name} onRemove={onRemove} />
      </div>
      <div className="subwhere">
        <select
          value={indoors || ""}
          aria-label={name.trim() ? t("{name}: indoors or outdoors", { name }) : t("Indoors or outdoors")}
          onChange={(e) => {
            const chosen = e.target.value;
            onEdit(([key, label]) => (chosen ? [key, label, chosen] : [key, label]) as Sub);
          }}
        >
          <option value="">{t("like the category")}</option>
          <option value="in">{t("indoors")}</option>
          <option value="out">{t("outdoors")}</option>
        </select>
        {shownAs && (
          <span className="small">
            <bdi>{shownAs}</bdi>
          </span>
        )}
      </div>
    </div>
  );
}

/** The name in the person's language, when it is not the one that is written here; else "". */
const otherName = (name: string, shown: string) => (shown === name ? "" : shown);

/** What the app calls it, in the person's language. */
const shownName = ({ name, tr }: Category) => tr?.[lang()]?.name || tt(name);

/** What is under the line of the open category. */
function CategoryFields({
  category,
  places,
  movesTo,
  onEdit,
  onAddSub,
  onRemove,
}: {
  category: Category;
  places: number;
  movesTo?: Category;
  onEdit: (edit: Edit<Category>) => void;
  onAddSub: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <>
      <label>
        {t("Name of the category")}
        <input
          value={category.name}
          dir="auto"
          maxLength={40}
          onChange={(e) =>
            onEdit((copy) => {
              copy.name = e.target.value;
            })
          }
        />
      </label>
      <label className="colorlab">
        {t("Colour")}
        <input
          type="color"
          value={category.color}
          onChange={(e) =>
            onEdit((copy) => {
              copy.color = e.target.value;
            })
          }
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={category.indoor}
          onChange={(e) =>
            onEdit((copy) => {
              copy.indoor = e.target.checked;
            })
          }
        />
        {t("Mostly indoors (for the filter “Indoor”)")}
      </label>
      <span className="lbl" id={`${id}icon`}>
        {t("Icon")}
      </span>
      <IconPicker
        icon={category.icon}
        label={`${id}icon`}
        onPick={(icon) =>
          onEdit((copy) => {
            copy.icon = icon;
          })
        }
      />
      <span className="lbl" id={`${id}subs`}>
        {t("Sub-categories")}
      </span>
      <div className="subs" role="group" aria-labelledby={`${id}subs`}>
        {category.subs.map((sub, i) => (
          <SubRow
            key={sub[0]}
            sub={sub}
            shownAs={otherName(sub[1], category.tr?.[lang()]?.subs?.[sub[0]] || t(sub[1]))}
            onEdit={(edit) =>
              onEdit((copy) => {
                copy.subs[i] = edit(copy.subs[i]);
              })
            }
            onRemove={() => onEdit((copy) => removeAt(copy.subs, i))}
          />
        ))}
        {category.subs.length < MOST_SUBS && (
          <button type="button" className="btn" onClick={onAddSub}>
            + {t("Sub-category")}
          </button>
        )}
      </div>
      <div className="row">
        <button type="button" className="btn danger" disabled={!movesTo} onClick={onRemove}>
          {places && movesTo
            ? tn(
                places,
                "Remove category ({n} place moves to “{name}”)",
                "Remove category ({n} places move to “{name}”)",
                { name: shownName(movesTo) },
              )
            : t("Remove category")}
        </button>
      </div>
    </>
  );
}

/** A category. places: how many use it. movesTo: the category they get when this one is removed; none: it is the only one, and
 *  stays. onEdit: change a copy of it. onMove: one up (-1) or down (1). */
export function CategoryRow({
  category,
  places,
  movesTo,
  isOpen,
  isFirst,
  isLast,
  onToggle,
  onMove,
  onEdit,
  onAddSub,
  onRemove,
}: {
  category: Category;
  places: number;
  movesTo?: Category;
  isOpen: boolean;
  isFirst: boolean;
  isLast: boolean;
  onToggle: () => void;
  onMove: (by: -1 | 1) => void;
  onEdit: (edit: Edit<Category>) => void;
  onAddSub: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const id = useId();
  const { name, color, icon } = category;
  const shownAs = otherName(name, shownName(category));
  return (
    <div className={`catrow${isOpen ? " open" : ""}`}>
      <div className="cattop">
        <button
          type="button"
          className="catopen"
          aria-expanded={isOpen}
          aria-controls={isOpen ? id : undefined}
          onClick={onToggle}
        >
          <span
            className="catsw"
            aria-hidden="true"
            style={{ background: color }}
            dangerouslySetInnerHTML={{ __html: iconSvg(icon) }}
          />
          <span>
            <b>
              <bdi>{name || "…"}</bdi>
            </b>
            <small>
              {shownAs && (
                <>
                  <bdi>{shownAs}</bdi> ·{" "}
                </>
              )}
              {tn(places, "{n} place", "{n} places")}
            </small>
          </span>
        </button>
        <span className="catmv">
          <button type="button" {...named(t("Move {name} up", { name }))} disabled={isFirst} onClick={() => onMove(-1)}>
            <Icon n="down" size={20} />
          </button>
          <button type="button" {...named(t("Move {name} down", { name }))} disabled={isLast} onClick={() => onMove(1)}>
            <Icon n="down" size={20} />
          </button>
        </span>
      </div>
      {isOpen && (
        <div className="catbody form" id={id}>
          <CategoryFields
            category={category}
            places={places}
            movesTo={movesTo}
            onEdit={onEdit}
            onAddSub={onAddSub}
            onRemove={onRemove}
          />
        </div>
      )}
    </div>
  );
}
