// Settings → Categories and filters: shape the map for this kind of trip without code. Start from a template (city, nature, road trip,
// beach & family, ski), then rename, reorder, recolour, change icons (a drawing or any emoji), add or remove categories and
// sub-categories, choose the quick filters and the search ideas. Saved into the trip's settings (trip/config, base
// "none": only these categories), checked by the server like every settings change.
import { useMemo, useState, type InputHTMLAttributes } from "react";
import { useApp } from "../data/store";
import { rawTripConfig } from "../data/sync";
import { Trouble, useFields, useSave, useUnsaved } from "./admin/save";
import { ICON_KEYS, iconSvg, type Place } from "../lib/places";
import {
  BUILT_IN_QUICK,
  isEmoji,
  tripCategories,
  tripFields,
  type FieldRule,
  type Sub,
  type TripField,
} from "../../../lib/shared.js";
import { PRESETS, presetConfig } from "../../../lib/presets.js";
import { tk, useT } from "../i18n";

type Cat = {
  key: string;
  name: string;
  icon: string;
  color: string;
  indoor: boolean;
  about?: string;
  subs: Sub[];
  tr?: unknown;
};
type Filter = {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
};
type Draft = { cats: Cat[]; filters: Filter[]; quick: string[]; ideas: [string, string][]; fields: TripField[] };
const TYPE_NAMES: Record<string, string> = {
  number: tk("Number"),
  text: tk("Text"),
  choice: tk("Choice"),
  yesno: tk("Yes / no"),
};

const QUICK_NAMES: Record<string, string> = {
  veg: tk("🌱 Vegetarian"),
  indoor: tk("☔ Indoor"),
  free: tk("🆓 Free"),
  calm: tk("🤫 Not crowded"),
};
const CITY_IDEAS: [string, string][] = [
  ["☕", "coffee"],
  ["🌇", "view"],
  ["🍺", "beer"],
  ["🥟", "local food"],
  ["🌱", "vegetarian"],
  ["☔", "rainy day"],
  ["🆓", "free"],
  ["📸", "photo"],
];
/** A key from a name (letters and digits only), unique among `taken`. */
const keyOf = (name: string, taken: Set<string>, pre: string) => {
  let k = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  if (!/^[a-z][a-z0-9_]{1,}$/.test(k)) k = pre;
  let out = k;
  let i = 2;
  while (taken.has(out)) out = `${k.slice(0, 20)}_${i++}`;
  return out;
};
/** The keys that places still use, also of what was removed here before. A new category or field must not get one of those, or it
 *  would show what was written for the old one. */
const usedKeys = (places: Iterable<Place>) => {
  const cats: string[] = [];
  const subs: string[] = [];
  const fields: string[] = [];
  const options: Record<string, string[]> = {};
  for (const p of places) {
    cats.push(p.cat);
    if (p.sub) subs.push(p.sub);
    for (const [k, v] of Object.entries(p.extra || {})) {
      fields.push(k);
      if (typeof v === "string") (options[k] ||= []).push(v);
    }
  }
  return { cats, subs, fields, options };
};
const AUTO = [
  "#2f5fd0",
  "#c2461f",
  "#0b7a69",
  "#c63c80",
  "#7a49c2",
  "#8f6208",
  "#237433",
  "#e03131",
  "#1c7ed6",
  "#7b5e3b",
];

function fromConfig(raw: Record<string, unknown>): Draft {
  const eff = tripCategories(raw);
  const cats = Object.entries(eff)
    .filter(([k]) => k !== "stay")
    .map(([key, c], i) => ({
      key,
      name: c.name,
      icon: c.icon,
      color: c.color || AUTO[i % AUTO.length],
      indoor: c.indoor,
      about: c.about,
      subs: c.subs.map((s) => [...s] as Sub),
      tr: c.tr,
    }));
  const quick = Array.isArray(raw.quick) ? (raw.quick as string[]) : raw.base === "none" ? [] : [...BUILT_IN_QUICK];
  const ideas = Array.isArray(raw.ideas) ? (raw.ideas as [string, string][]) : raw.base === "none" ? [] : CITY_IDEAS;
  return {
    cats,
    filters: Array.isArray(raw.filters) ? structuredClone(raw.filters as Filter[]) : [],
    quick,
    ideas: structuredClone(ideas),
    fields: structuredClone(tripFields(raw)),
  };
}

/** Settings → Categories and filters. */
export default function CategoryEditor() {
  const t = useT();
  const places = useApp((x) => x.places);
  const s = useSave();
  const { busy } = s;
  const { f: d, setF: setD, sent, answered } = useFields<Draft>(() => fromConfig(s.data));
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tpl, setTpl] = useState<string | null>(null);
  useUnsaved(dirty);
  const counts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const p of places.values()) {
      const k = p.cat === "trip" ? "stay" : p.cat;
      n[k] = (n[k] || 0) + 1;
    }
    return n;
  }, [places]);
  const used = useMemo(() => usedKeys(places.values()), [places]);
  const change = (fn: (x: Draft) => void) => {
    setD((x) => {
      const y = structuredClone(x);
      fn(y);
      return y;
    });
    setDirty(true);
  };
  const allSubs = d.cats.flatMap((c) => c.subs.map((s) => [s[0], `${s[1]} · ${c.name}`] as [string, string]));

  const save = async () => {
    sent();
    const raw = s.data;
    const stay = (raw.categories as Record<string, unknown> | undefined)?.stay;
    const categories: Record<string, unknown> = {};
    for (const c of d.cats)
      categories[c.key] = {
        name: c.name.trim() || c.key,
        icon: c.icon,
        color: c.color,
        indoor: c.indoor,
        subs: c.subs.filter((s) => s[1].trim()),
        ...(c.about ? { about: c.about } : {}),
        ...(c.tr ? { tr: c.tr } : {}),
      };
    if (stay) categories.stay = stay;
    const fields = d.fields
      .filter((f) => f.label.trim())
      .map((f) => ({
        ...f,
        label: f.label.trim(),
        ...(f.type === "choice" ? { options: (f.options || []).filter((o) => o[1].trim()) } : { options: undefined }),
        ...(f.type === "number" ? {} : { unit: undefined }),
        ...(f.cats?.length ? {} : { cats: undefined }),
      }));
    const fkeys = new Set(fields.map((f) => f.key));
    const empty = (r: FieldRule) => (r.eq === undefined || r.eq === "") && r.min === undefined && r.max === undefined;
    const filters = d.filters
      .map((f) => (f.field && (!fkeys.has(f.field.key) || empty(f.field)) ? { ...f, field: undefined } : f))
      .filter((f) => f.label.trim() && ((f.tags || []).length || (f.subs || []).length || f.field));
    const saved = await s.save({
      base: "none",
      categories,
      filters: JSON.parse(JSON.stringify(filters)),
      quick: d.quick,
      ideas: d.ideas.filter(([e, w]) => e.trim() && w.trim()),
      fields: JSON.parse(JSON.stringify(fields)),
    });
    if (saved) stored(saved);
  };
  const show = (data: Record<string, unknown>) => {
    setDirty(false);
    setTpl(null);
    setD(fromConfig(data));
  };
  /** Saved; what was changed here while that was on its way stays, still to be saved. */
  const stored = (data: Record<string, unknown>) => {
    const to = fromConfig(data);
    setDirty(JSON.stringify(answered(to)) !== JSON.stringify(to));
    setTpl(null);
  };
  const applyTemplate = async (name: string) => {
    sent();
    const saved = await s.save(presetConfig(name)!, { all: true });
    if (saved) show(saved);
  };

  const tplCats = (name: string) => Object.keys(name === "city" ? tripCategories({}) : PRESETS[name].categories || {});
  const lost = (name: string) => {
    const keep = new Set([...tplCats(name), "stay"]);
    return [...places.values()].filter((p) => !keep.has(p.cat === "trip" ? "stay" : p.cat)).length;
  };

  return (
    <div className="cated">
      <details className="srcs" open={!!tpl}>
        <summary>{t("Start from a template")}</summary>
        <div className="tpls">
          {Object.entries(PRESETS).map(([k, p]) => (
            <button key={k} className={`tpl${tpl === k ? " on" : ""}`} onClick={() => setTpl(k)}>
              <b>
                {p.emoji} {t(p.name)}
              </b>
              <span className="small">{t(p.about)}</span>
            </button>
          ))}
        </div>
        {tpl && (
          <div className="rollbox">
            <p className="small">
              {t("This replaces the categories, quick filters and search ideas with the template’s. Your places stay.")}{" "}
              {(PRESETS[tpl].mapStyle === "topo") !== (rawTripConfig().mapStyle === "topo") &&
                tpl !== "city" &&
                t("It also switches the map to {style}, so phones download the map again.", {
                  style: PRESETS[tpl].mapStyle === "topo" ? t("Topographic (trails, contours)") : t("Streets"),
                })}{" "}
              {lost(tpl) > 0 &&
                t(
                  "{n} places use a category the template doesn’t have: they’ll show under the first category until you change them.",
                  { n: String(lost(tpl)) },
                )}
            </p>
            <div className="row">
              <button
                className="btn small-btn primary"
                id="tplApply"
                disabled={busy}
                onClick={() => applyTemplate(tpl)}
              >
                {t("Use this template")}
              </button>
              <button className="btn small-btn" onClick={() => setTpl(null)}>
                {t("Cancel")}
              </button>
            </div>
          </div>
        )}
      </details>

      <h4>{t("Categories")}</h4>
      <p className="small">
        {t("Tap one to change its name, icon, colour and sub-categories. The order here is the order on the map.")}
      </p>
      {d.cats.map((c, i) => (
        <div key={c.key} className={`catrow${open === c.key ? " open" : ""}`}>
          <div className="cattop" onClick={() => setOpen(open === c.key ? null : c.key)}>
            <span
              className="catsw"
              style={{ background: c.color }}
              dangerouslySetInnerHTML={{ __html: iconSvg(c.icon) }}
            />
            <b>{c.name || "…"}</b>
            <span className="small">{t("{n} places", { n: String(counts[c.key] || 0) })}</span>
            <span className="catmv">
              <button
                aria-label={t("Move up")}
                disabled={i === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  change((x) => {
                    [x.cats[i - 1], x.cats[i]] = [x.cats[i], x.cats[i - 1]];
                  });
                }}
              >
                ▲
              </button>
              <button
                aria-label={t("Move down")}
                disabled={i === d.cats.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  change((x) => {
                    [x.cats[i + 1], x.cats[i]] = [x.cats[i], x.cats[i + 1]];
                  });
                }}
              >
                ▼
              </button>
            </span>
          </div>
          {open === c.key && (
            <div className="catbody form">
              <label>
                {t("Name")}
                <input
                  value={c.name}
                  maxLength={40}
                  onChange={(e) =>
                    change((x) => {
                      x.cats[i].name = e.target.value;
                    })
                  }
                />
              </label>
              <div className="row">
                <label className="colorlab">
                  {t("Colour")}
                  <input
                    type="color"
                    value={c.color}
                    onChange={(e) =>
                      change((x) => {
                        x.cats[i].color = e.target.value;
                      })
                    }
                  />
                </label>
                <label className="small chk">
                  <input
                    type="checkbox"
                    checked={c.indoor}
                    onChange={(e) =>
                      change((x) => {
                        x.cats[i].indoor = e.target.checked;
                      })
                    }
                  />{" "}
                  {t("Mostly indoors (for ☔)")}
                </label>
              </div>
              <span className="small">{t("Icon")}</span>
              <div className="icongrid">
                {ICON_KEYS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    aria-label={ic}
                    aria-pressed={c.icon === ic}
                    onClick={() =>
                      change((x) => {
                        x.cats[i].icon = ic;
                      })
                    }
                    dangerouslySetInnerHTML={{ __html: iconSvg(ic) }}
                  />
                ))}
                <input
                  className="emojiin"
                  aria-label={t("Or an emoji")}
                  placeholder={t("or 🙂")}
                  maxLength={8}
                  value={isEmoji(c.icon) ? c.icon : ""}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    if (isEmoji(v))
                      change((x) => {
                        x.cats[i].icon = v;
                      });
                  }}
                />
              </div>
              <span className="small">{t("Sub-categories")}</span>
              {c.subs.map((s, j) => (
                <div key={s[0]} className="row subrow">
                  <input
                    value={s[1]}
                    maxLength={40}
                    aria-label={t("Name")}
                    onChange={(e) =>
                      change((x) => {
                        x.cats[i].subs[j][1] = e.target.value;
                      })
                    }
                  />
                  <select
                    value={s[2] || ""}
                    aria-label={t("Indoors or outdoors")}
                    onChange={(e) =>
                      change((x) => {
                        const v = e.target.value;
                        x.cats[i].subs[j] = (v ? [s[0], x.cats[i].subs[j][1], v] : [s[0], x.cats[i].subs[j][1]]) as Sub;
                      })
                    }
                  >
                    <option value="">{t("like the category")}</option>
                    <option value="in">{t("indoors")}</option>
                    <option value="out">{t("outdoors")}</option>
                  </select>
                  <button
                    className="btn small-btn danger"
                    aria-label={t("Remove")}
                    onClick={() =>
                      change((x) => {
                        x.cats[i].subs.splice(j, 1);
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
              {c.subs.length < 20 && (
                <button
                  className="btn small-btn"
                  onClick={() =>
                    change((x) => {
                      const taken = new Set([...x.cats.flatMap((y) => y.subs.map((s) => s[0])), ...used.subs]);
                      x.cats[i].subs.push([keyOf("", taken, `sub${taken.size + 1}`), ""]);
                    })
                  }
                >
                  + {t("Sub-category")}
                </button>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <button
                  className="btn small-btn danger"
                  disabled={d.cats.length <= 1}
                  onClick={() =>
                    change((x) => {
                      x.cats.splice(i, 1);
                      setOpen(null);
                    })
                  }
                >
                  {counts[c.key]
                    ? t("Remove category ({n} places move to the first one)", { n: String(counts[c.key]) })
                    : t("Remove category")}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
      {d.cats.length < 24 && (
        <button
          className="btn"
          id="catAdd"
          onClick={() =>
            change((x) => {
              const taken = new Set(x.cats.map((c) => c.key).concat("stay", "all", "trip", used.cats));
              const key = keyOf("", taken, `cat${x.cats.length + 1}`);
              x.cats.push({
                key,
                name: t("New category"),
                icon: "star",
                color: AUTO[x.cats.length % AUTO.length],
                indoor: false,
                subs: [],
              });
              setOpen(key);
            })
          }
        >
          + {t("Add a category")}
        </button>
      )}

      <h4>{t("Place fields")}</h4>
      <p className="small">
        {t(
          "Extra details a place can have, e.g. a hike’s distance, ascent or difficulty. Shown on the card and the place page, and usable in filters.",
        )}
      </p>
      {d.fields.map((f, i) => (
        <div key={f.key} className="filtrow form fieldrow">
          <div className="row">
            <input
              value={f.label}
              maxLength={30}
              placeholder={t("Label")}
              aria-label={t("Label")}
              onChange={(e) =>
                change((x) => {
                  x.fields[i].label = e.target.value;
                })
              }
            />
            <select
              value={f.type}
              aria-label={t("Type")}
              onChange={(e) =>
                change((x) => {
                  const ty = e.target.value as TripField["type"];
                  x.fields[i].type = ty;
                  if (ty === "choice" && !(x.fields[i].options || []).length)
                    x.fields[i].options = [
                      ["a", ""],
                      ["b", ""],
                    ];
                })
              }
            >
              {Object.entries(TYPE_NAMES).map(([k, n]) => (
                <option key={k} value={k}>
                  {t(n)}
                </option>
              ))}
            </select>
            {f.type === "number" && (
              <Typed
                className="unitin"
                value={f.unit}
                show={(v) => v || ""}
                read={(s) => s.trim() || undefined}
                maxLength={8}
                placeholder={t("unit")}
                aria-label={t("Unit")}
                onValue={(v) =>
                  change((x) => {
                    x.fields[i].unit = v;
                  })
                }
              />
            )}
            <button
              className="btn small-btn danger"
              aria-label={t("Remove")}
              onClick={() =>
                change((x) => {
                  x.fields.splice(i, 1);
                })
              }
            >
              ✕
            </button>
          </div>
          {f.type === "choice" && (
            <>
              {(f.options || []).map((o, j) => (
                <div key={o[0]} className="row subrow">
                  <input
                    value={o[1]}
                    maxLength={30}
                    placeholder={t("Option")}
                    aria-label={t("Option")}
                    onChange={(e) =>
                      change((x) => {
                        x.fields[i].options![j][1] = e.target.value;
                      })
                    }
                  />
                  <button
                    className="btn small-btn danger"
                    aria-label={t("Remove")}
                    disabled={(f.options || []).length <= 2}
                    onClick={() =>
                      change((x) => {
                        x.fields[i].options!.splice(j, 1);
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
              {(f.options || []).length < 12 && (
                <button
                  className="btn small-btn"
                  onClick={() =>
                    change((x) => {
                      const taken = new Set([
                        ...(x.fields[i].options || []).map((o) => o[0]),
                        ...(used.options[f.key] || []),
                      ]);
                      x.fields[i].options!.push([keyOf("", taken, `o${taken.size + 1}`), ""]);
                    })
                  }
                >
                  + {t("Option")}
                </button>
              )}
            </>
          )}
          <select
            multiple
            value={f.cats || []}
            aria-label={t("For categories")}
            title={t("For categories (none: all)")}
            onChange={(e) =>
              change((x) => {
                x.fields[i].cats = [...e.target.selectedOptions].map((o) => o.value);
              })
            }
          >
            {d.cats.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
            <option value="stay">{t("Stays")}</option>
          </select>
          <span className="small">{t("For categories (none selected: all but stays)")}</span>
        </div>
      ))}
      {d.fields.length < 12 && (
        <button
          className="btn small-btn"
          id="fieldAdd"
          onClick={() =>
            change((x) => {
              const taken = new Set([...x.fields.map((f) => f.key), ...used.fields]);
              x.fields.push({ key: keyOf("", taken, `x${taken.size + 1}`), label: "", type: "number" });
            })
          }
        >
          + {t("Field")}
        </button>
      )}

      <h4>{t("Quick filters")}</h4>
      <div className="row wrap">
        {BUILT_IN_QUICK.map((q) => (
          <label key={q} className="small chk">
            <input
              type="checkbox"
              checked={d.quick.includes(q)}
              onChange={(e) =>
                change((x) => {
                  x.quick = e.target.checked ? [...x.quick, q] : x.quick.filter((y) => y !== q);
                })
              }
            />{" "}
            {t(QUICK_NAMES[q])}
          </label>
        ))}
      </div>
      <p className="small">
        {t("Your own filters: a place matches if it has one of the keywords, or one of the sub-categories.")}
      </p>
      {d.filters.map((f, i) => (
        <div key={f.key} className="filtrow form">
          <div className="row">
            <input
              className="emojiin"
              value={f.emoji}
              maxLength={8}
              aria-label={t("Emoji")}
              onChange={(e) =>
                change((x) => {
                  x.filters[i].emoji = e.target.value;
                })
              }
            />
            <input
              value={f.label}
              maxLength={30}
              placeholder={t("Label")}
              aria-label={t("Label")}
              onChange={(e) =>
                change((x) => {
                  x.filters[i].label = e.target.value;
                })
              }
            />
            <button
              className="btn small-btn danger"
              aria-label={t("Remove")}
              onClick={() =>
                change((x) => {
                  x.filters.splice(i, 1);
                })
              }
            >
              ✕
            </button>
          </div>
          <Typed
            value={f.tags || []}
            show={(v) => v.join(", ")}
            read={(s) =>
              s
                .split(",")
                .map((w) => w.trim())
                .filter(Boolean)
                .slice(0, 12)
            }
            placeholder={t("keywords, comma separated")}
            aria-label={t("Keywords")}
            onValue={(v) =>
              change((x) => {
                x.filters[i].tags = v;
              })
            }
          />
          <select
            multiple
            value={f.subs || []}
            aria-label={t("Sub-categories")}
            onChange={(e) =>
              change((x) => {
                x.filters[i].subs = [...e.target.selectedOptions].map((o) => o.value).slice(0, 12);
              })
            }
          >
            {allSubs.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
          {d.fields.some((x) => x.type !== "text") && (
            <RuleEdit
              rule={f.field}
              fields={d.fields}
              onChange={(r) =>
                change((x) => {
                  x.filters[i].field = r;
                })
              }
            />
          )}
        </div>
      ))}
      {d.filters.length < 12 && (
        <button
          className="btn small-btn"
          onClick={() =>
            change((x) => {
              const taken = new Set(x.filters.map((f) => f.key));
              x.filters.push({ key: keyOf("", taken, `f${taken.size + 1}`), emoji: "⭐", label: "", tags: [] });
            })
          }
        >
          + {t("Filter")}
        </button>
      )}

      <h4>{t("Search ideas")}</h4>
      <p className="small">{t("Shown under an empty search box (only those that find something).")}</p>
      {d.ideas.map(([e, w], i) => (
        <div key={i} className="row subrow">
          <input
            className="emojiin"
            value={e}
            maxLength={8}
            aria-label={t("Emoji")}
            onChange={(ev) =>
              change((x) => {
                x.ideas[i][0] = ev.target.value;
              })
            }
          />
          <input
            value={w}
            maxLength={30}
            aria-label={t("Word")}
            onChange={(ev) =>
              change((x) => {
                x.ideas[i][1] = ev.target.value;
              })
            }
          />
          <button
            className="btn small-btn danger"
            aria-label={t("Remove")}
            onClick={() =>
              change((x) => {
                x.ideas.splice(i, 1);
              })
            }
          >
            ✕
          </button>
        </div>
      ))}
      {d.ideas.length < 16 && (
        <button
          className="btn small-btn"
          onClick={() =>
            change((x) => {
              x.ideas.push(["🔎", ""]);
            })
          }
        >
          + {t("Idea")}
        </button>
      )}

      <Trouble
        s={s}
        onData={(x, over) => {
          if (over) stored(x);
          else {
            show(x);
            setDirty(JSON.stringify(x) !== JSON.stringify(s.conflict?.theirs.data));
          }
        }}
      />
      <div className="savebar">
        <button className="btn primary" id="catSave" disabled={!dirty || busy} onClick={save}>
          {t("Save categories")}
        </button>
        {dirty && (
          <button
            className="btn"
            onClick={() => {
              show(s.data);
              s.setProblem(null);
            }}
          >
            {t("Undo my edits")}
          </button>
        )}
      </div>
    </div>
  );
}

/** A box for a value that is stored otherwise than it is typed ("a, b" for a list, "7,5" for a number). It shows what is typed for as
 *  long as that stands for the value: a comma or space just typed stays, and a value set from elsewhere (Undo) is shown. */
function Typed<V>({
  value,
  show,
  read,
  onValue,
  ...input
}: {
  value: V;
  show: (v: V) => string;
  read: (s: string) => V;
  onValue: (v: V) => void;
} & InputHTMLAttributes<HTMLInputElement>) {
  const [text, setText] = useState(() => show(value));
  return (
    <input
      {...input}
      value={JSON.stringify(read(text)) === JSON.stringify(value) ? text : show(value)}
      onChange={(e) => {
        setText(e.target.value);
        onValue(read(e.target.value));
      }}
    />
  );
}

/** A filter's rule on one of the trip's fields: a choice or yes/no value, or a number range. */
function RuleEdit({
  rule,
  fields,
  onChange,
}: {
  rule?: FieldRule;
  fields: TripField[];
  onChange: (r?: FieldRule) => void;
}) {
  const t = useT();
  const f = fields.find((x) => x.key === rule?.key);
  const num = (s: string) => {
    const n = Number(s.replace(",", "."));
    return s.trim() && Number.isFinite(n) ? n : undefined;
  };
  const shown = (v?: number) => String(v ?? "");
  return (
    <div className="row wrap rulerow">
      <select
        value={rule?.key || ""}
        aria-label={t("Field rule")}
        onChange={(e) => {
          const k = e.target.value;
          const nf = fields.find((x) => x.key === k);
          onChange(
            !nf
              ? undefined
              : nf.type === "number"
                ? { key: k, max: 10 }
                : nf.type === "yesno"
                  ? { key: k, eq: true }
                  : { key: k, eq: nf.options?.[0]?.[0] || "" },
          );
        }}
      >
        <option value="">{t("No field rule")}</option>
        {fields
          .filter((x) => x.type !== "text" && x.label.trim())
          .map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
      </select>
      {f?.type === "choice" && (
        <select
          value={String(rule?.eq ?? "")}
          aria-label={t("Value")}
          onChange={(e) => onChange({ key: f.key, eq: e.target.value })}
        >
          {(f.options || []).map(([k, n]) => (
            <option key={k} value={k}>
              {n || k}
            </option>
          ))}
        </select>
      )}
      {f?.type === "yesno" && (
        <select
          value={rule?.eq === false ? "no" : "yes"}
          aria-label={t("Value")}
          onChange={(e) => onChange({ key: f.key, eq: e.target.value === "yes" })}
        >
          <option value="yes">{t("Yes")}</option>
          <option value="no">{t("No")}</option>
        </select>
      )}
      {f?.type === "number" && (
        <>
          <label className="small">
            {t("from")}
            <Typed
              className="unitin"
              inputMode="decimal"
              value={rule?.min}
              show={shown}
              read={num}
              onValue={(min) => onChange({ key: f.key, min, max: rule?.max })}
            />
          </label>
          <label className="small">
            {t("to")}
            <Typed
              className="unitin"
              inputMode="decimal"
              value={rule?.max}
              show={shown}
              read={num}
              onValue={(max) => onChange({ key: f.key, min: rule?.min, max })}
            />
          </label>
          {f.unit && <span className="small">{f.unit}</span>}
        </>
      )}
    </div>
  );
}
