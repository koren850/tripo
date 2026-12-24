// One category in the category editor: a line with its icon and the arrows that move it, and, when it is open, its name,
// colour, icon and sub-categories.
import type { MouseEvent } from "react";
import { isEmoji, type Sub } from "../../../../lib/shared.js";
import { useT } from "../../i18n";
import { ICON_KEYS, iconSvg } from "../../lib/places";
import type { Category, Edit } from "./categoryDraft";

const MOST_SUBS = 20;

/** A drawing, or any emoji. */
function IconPicker({ icon, onPick }: { icon: string; onPick: (icon: string) => void }) {
  const t = useT();
  return (
    <div className="icongrid">
      {ICON_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          aria-label={key}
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

/** One sub-category: its name, and whether it is indoors when that differs from its category. */
function SubRow({
  sub,
  onEdit,
  onRemove,
}: {
  sub: Sub;
  onEdit: (edit: (sub: Sub) => Sub) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [, name, indoors] = sub;
  return (
    <div className="row subrow">
      <input
        value={name}
        maxLength={40}
        aria-label={t("Name")}
        onChange={(e) => {
          const typed = e.target.value;
          onEdit(([key, , ...rest]) => [key, typed, ...rest] as Sub);
        }}
      />
      <select
        value={indoors || ""}
        aria-label={t("Indoors or outdoors")}
        onChange={(e) => {
          const chosen = e.target.value;
          onEdit(([key, label]) => (chosen ? [key, label, chosen] : [key, label]) as Sub);
        }}
      >
        <option value="">{t("like the category")}</option>
        <option value="in">{t("indoors")}</option>
        <option value="out">{t("outdoors")}</option>
      </select>
      <button className="btn small-btn danger" aria-label={t("Remove")} onClick={onRemove}>
        ✕
      </button>
    </div>
  );
}

/** What is under the line of the open category. */
function CategoryFields({
  category,
  places,
  isOnly,
  onEdit,
  onAddSub,
  onRemove,
}: {
  category: Category;
  places: number;
  isOnly: boolean;
  onEdit: (edit: Edit<Category>) => void;
  onAddSub: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="catbody form">
      <label>
        {t("Name")}
        <input
          value={category.name}
          maxLength={40}
          onChange={(e) =>
            onEdit((copy) => {
              copy.name = e.target.value;
            })
          }
        />
      </label>
      <div className="row">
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
        <label className="small chk">
          <input
            type="checkbox"
            checked={category.indoor}
            onChange={(e) =>
              onEdit((copy) => {
                copy.indoor = e.target.checked;
              })
            }
          />{" "}
          {t("Mostly indoors (for ☔)")}
        </label>
      </div>
      <span className="small">{t("Icon")}</span>
      <IconPicker
        icon={category.icon}
        onPick={(icon) =>
          onEdit((copy) => {
            copy.icon = icon;
          })
        }
      />
      <span className="small">{t("Sub-categories")}</span>
      {category.subs.map((sub, i) => (
        <SubRow
          key={sub[0]}
          sub={sub}
          onEdit={(edit) =>
            onEdit((copy) => {
              copy.subs[i] = edit(copy.subs[i]);
            })
          }
          onRemove={() =>
            onEdit((copy) => {
              copy.subs.splice(i, 1);
            })
          }
        />
      ))}
      {category.subs.length < MOST_SUBS && (
        <button className="btn small-btn" onClick={onAddSub}>
          + {t("Sub-category")}
        </button>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn small-btn danger" disabled={isOnly} onClick={onRemove}>
          {places
            ? t("Remove category ({n} places move to the first one)", { n: String(places) })
            : t("Remove category")}
        </button>
      </div>
    </div>
  );
}

/** A category. places: how many use it. onEdit: change a copy of it. onMove: one up (-1) or down (1). */
export function CategoryRow({
  category,
  places,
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
  const move = (by: -1 | 1) => (e: MouseEvent) => {
    e.stopPropagation(); // the line itself opens the category
    onMove(by);
  };
  return (
    <div className={`catrow${isOpen ? " open" : ""}`}>
      <div className="cattop" onClick={onToggle}>
        <span
          className="catsw"
          style={{ background: category.color }}
          dangerouslySetInnerHTML={{ __html: iconSvg(category.icon) }}
        />
        <b>{category.name || "…"}</b>
        <span className="small">{t("{n} places", { n: String(places) })}</span>
        <span className="catmv">
          <button aria-label={t("Move up")} disabled={isFirst} onClick={move(-1)}>
            ▲
          </button>
          <button aria-label={t("Move down")} disabled={isLast} onClick={move(1)}>
            ▼
          </button>
        </span>
      </div>
      {isOpen && (
        <CategoryFields
          category={category}
          places={places}
          isOnly={isFirst && isLast}
          onEdit={onEdit}
          onAddSub={onAddSub}
          onRemove={onRemove}
        />
      )}
    </div>
  );
}
