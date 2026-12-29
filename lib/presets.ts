// Starter templates for a new trip's categories, sub-categories, quick filters and search ideas. Picking one copies it
// into the trip's settings (trip/config), where the owner then changes anything in the app (Settings → Categories and filters).
// "city" is the app's built-in default (CATEGORIES in lib/categories.ts), so a city trip needs nothing copied.
// Sub-categories: [key, name, "in"|"out"?] ("in"/"out": indoors or outdoors, for the filter "Indoor").
import type { Sub, TripField, TripFilter } from "./shared.ts";

/** A category of a template; tr: its names in the app's own languages. */
export type PresetCategory = {
  name: string;
  icon: string;
  color: string;
  indoor: boolean;
  subs: Sub[];
  about?: string;
};
/** A template: the settings it gives a trip. */
export type Preset = {
  name: string;
  about: string;
  emoji: string;
  travel?: "walk" | "drive" | "hike";
  quick?: string[];
  mapStyle?: "topo";
  categories?: Record<string, PresetCategory>;
  fields?: TripField[];
  filters?: TripFilter[];
  ideas?: [string, string][];
};
const tk = (en: string) => en; // English text the app shows (listed for translation by the build)

/** The templates, by the key that apply_template and presetConfig take. What an entry can hold: Preset in
 *  presets.ts. */
export const PRESETS: Record<string, Preset> = {
  city: { name: tk("City trip"), about: tk("Food, cafés, bars, sights, museums, markets and shopping"), emoji: "🏙️" },
  nature: {
    name: tk("Nature & hiking"),
    about: tk("Trails, peaks, huts, lakes and viewpoints"),
    emoji: "🥾",
    travel: "hike",
    quick: ["free"],
    mapStyle: "topo",
    categories: {
      trail: {
        name: tk("Trails"),
        icon: "trail",
        color: "#2b8a3e",
        indoor: false,
        subs: [
          ["easy", tk("Easy walks")],
          ["day", tk("Day hikes")],
          ["ridge", tk("Ridges & summits")],
          ["via", tk("Via ferrata & climbing")],
          ["loop", tk("Loops")],
        ],
      },
      peak: {
        name: tk("Peaks & viewpoints"),
        icon: "peak",
        color: "#5c7cfa",
        indoor: false,
        subs: [
          ["summit", tk("Summits")],
          ["view", tk("Viewpoints")],
          ["sunrise", tk("Sunrise & sunset")],
        ],
      },
      water: {
        name: tk("Lakes & water"),
        icon: "water",
        color: "#1c7ed6",
        indoor: false,
        subs: [
          ["lake", tk("Lakes")],
          ["fall", tk("Waterfalls")],
          ["swim", tk("Swimming")],
          ["spring", tk("Drinking water")],
        ],
      },
      hut: {
        name: tk("Huts & food"),
        icon: "hut",
        color: "#c2410c",
        indoor: true,
        subs: [
          ["hut", tk("Mountain huts")],
          ["food", tk("Restaurants")],
          ["picnic", tk("Picnic spots"), "out"],
        ],
      },
      nature: {
        name: tk("Nature"),
        icon: "flower",
        color: "#2f9e44",
        indoor: false,
        subs: [
          ["forest", tk("Forests & parks")],
          ["wildlife", tk("Wildlife")],
          ["caves", tk("Caves"), "in"],
        ],
      },
      village: {
        name: tk("Villages & culture"),
        icon: "sight",
        color: "#7b5e3b",
        indoor: true,
        subs: [
          ["village", tk("Villages"), "out"],
          ["museum", tk("Museums")],
          ["church", tk("Churches & chapels")],
        ],
      },
      practical: {
        name: tk("Practical"),
        icon: "parking",
        color: "#495057",
        indoor: false,
        subs: [
          ["parking", tk("Parking & trailheads")],
          ["lift", tk("Lifts & cable cars")],
          ["shop", tk("Shops & supplies"), "in"],
          ["wc", tk("Toilets")],
        ],
      },
    },
    fields: [
      {
        key: "level",
        label: tk("Difficulty"),
        type: "choice",
        options: [
          ["easy", tk("Easy")],
          ["moderate", tk("Moderate")],
          ["hard", tk("Hard")],
        ],
        cats: ["trail", "peak"],
      },
      { key: "km", label: tk("Distance"), type: "number", unit: "km", cats: ["trail"] },
      { key: "ascent", label: tk("Ascent"), type: "number", unit: "m", cats: ["trail", "peak"] },
      { key: "hours", label: tk("Duration"), type: "number", unit: "h", cats: ["trail"] },
      { key: "loop", label: tk("Loop"), type: "yesno", cats: ["trail"] },
    ],
    filters: [
      {
        key: "easy",
        emoji: "👟",
        label: tk("Easy"),
        tags: ["easy"],
        subs: ["easy"],
        field: { key: "level", eq: "easy" },
      },
      { key: "short", emoji: "⏱️", label: tk("Under 10 km"), field: { key: "km", max: 10 } },
      { key: "water", emoji: "💧", label: tk("Water"), tags: ["water", "drinking water"], subs: ["spring"] },
    ],
    ideas: [
      ["🥾", tk("hike")],
      ["🏔️", tk("summit")],
      ["💧", tk("water")],
      ["🏠", tk("hut")],
      ["🌅", tk("sunset")],
      ["🧺", tk("picnic")],
      ["🅿️", tk("parking")],
    ],
  },
  road: {
    name: tk("Road trip"),
    about: tk("Stops along the way, scenic drives, places to sleep and fuel"),
    emoji: "🚗",
    travel: "drive",
    quick: ["veg", "free"],
    fields: [
      { key: "km", label: tk("Drive"), type: "number", unit: "km", cats: ["drive"] },
      { key: "ev", label: tk("EV charging"), type: "yesno", cats: ["practical", "stay"] },
    ],
    categories: {
      stop: {
        name: tk("Stops & sights"),
        icon: "sight",
        color: "#2f5fd0",
        indoor: false,
        subs: [
          ["town", tk("Towns")],
          ["landmark", tk("Landmarks")],
          ["view", tk("Viewpoints")],
          ["museum", tk("Museums"), "in"],
        ],
      },
      drive: {
        name: tk("Scenic drives"),
        icon: "car",
        color: "#0b7a69",
        indoor: false,
        subs: [
          ["road", tk("Scenic roads")],
          ["pass", tk("Mountain passes")],
          ["coast", tk("Coast roads")],
        ],
      },
      nature: {
        name: tk("Nature"),
        icon: "hike",
        color: "#2b8a3e",
        indoor: false,
        subs: [
          ["walk", tk("Short walks")],
          ["lake", tk("Lakes & beaches")],
          ["park", tk("Parks")],
        ],
      },
      food: {
        name: tk("Food"),
        icon: "food",
        color: "#c2461f",
        indoor: true,
        subs: [
          ["local", tk("Local food")],
          ["quick", tk("Quick & cheap")],
          ["cafe", tk("Cafés")],
        ],
      },
      fun: {
        name: tk("Activities"),
        icon: "activity",
        color: "#e03131",
        indoor: true,
        subs: [
          ["tour", tk("Tours")],
          ["sport", tk("Sport & adventure"), "out"],
          ["kids", tk("Kids")],
        ],
      },
      practical: {
        name: tk("On the road"),
        icon: "fuel",
        color: "#495057",
        indoor: false,
        subs: [
          ["fuel", tk("Fuel & charging")],
          ["parking", tk("Parking")],
          ["shop", tk("Supermarkets"), "in"],
          ["wc", tk("Rest stops")],
        ],
      },
    },
    filters: [{ key: "kids", emoji: "🧒", label: tk("Kids"), tags: ["kids", "family"], subs: ["kids"] }],
    ideas: [
      ["⛽", tk("fuel")],
      ["🌄", tk("view")],
      ["🍔", tk("food")],
      ["🅿️", tk("parking")],
      ["🛒", tk("supermarket")],
      ["🚻", tk("toilet")],
    ],
  },
  beach: {
    name: tk("Beach & family"),
    about: tk("Beaches, kids' activities, food and easy days out"),
    emoji: "🏖️",
    travel: "walk",
    quick: ["veg", "indoor", "free", "calm"],
    categories: {
      beach: {
        name: tk("Beaches"),
        icon: "beach",
        color: "#1c7ed6",
        indoor: false,
        subs: [
          ["sandy", tk("Sandy beaches")],
          ["quiet", tk("Quiet coves")],
          ["kids", tk("Good for kids")],
          ["snorkel", tk("Snorkelling")],
        ],
      },
      kids: {
        name: tk("Kids & family"),
        icon: "kids",
        color: "#f08c00",
        indoor: true,
        subs: [
          ["play", tk("Playgrounds"), "out"],
          ["water", tk("Water parks"), "out"],
          ["animals", tk("Zoos & animals"), "out"],
          ["indoor", tk("Indoor play")],
        ],
      },
      food: {
        name: tk("Food"),
        icon: "food",
        color: "#c2461f",
        indoor: true,
        subs: [
          ["local", tk("Local food")],
          ["seafood", tk("Seafood")],
          ["kids", tk("Kid-friendly")],
          ["icecream", tk("Ice cream"), "out"],
        ],
      },
      activity: {
        name: tk("Activities"),
        icon: "activity",
        color: "#0b7a69",
        indoor: false,
        subs: [
          ["boat", tk("Boat trips")],
          ["water", tk("Water sports")],
          ["walk", tk("Walks")],
          ["rainy", tk("Rainy-day ideas"), "in"],
        ],
      },
      sight: {
        name: tk("Sights & towns"),
        icon: "sight",
        color: "#2f5fd0",
        indoor: false,
        subs: [
          ["town", tk("Old towns")],
          ["view", tk("Viewpoints")],
          ["museum", tk("Museums"), "in"],
        ],
      },
      shopping: {
        name: tk("Shops & markets"),
        icon: "shopping",
        color: "#c0396b",
        indoor: true,
        subs: [
          ["market", tk("Markets"), "out"],
          ["super", tk("Supermarkets")],
          ["pharmacy", tk("Pharmacies")],
        ],
      },
    },
    filters: [
      { key: "kids", emoji: "🧒", label: tk("Kids"), tags: ["kids", "family"], subs: ["kids", "play"] },
      { key: "shade", emoji: "⛱️", label: tk("Shade"), tags: ["shade"] },
    ],
    ideas: [
      ["🏖️", tk("beach")],
      ["🍦", tk("ice cream")],
      ["🛝", tk("playground")],
      ["☔", tk("rainy day")],
      ["🐟", tk("seafood")],
      ["⛵", tk("boat")],
    ],
  },
  ski: {
    name: tk("Ski trip"),
    about: tk("Slopes, lifts, rentals, mountain food and après-ski"),
    emoji: "⛷️",
    travel: "walk",
    quick: ["veg", "indoor"],
    mapStyle: "topo",
    categories: {
      slope: {
        name: tk("Slopes"),
        icon: "ski",
        color: "#1c7ed6",
        indoor: false,
        subs: [
          ["green", tk("Beginner")],
          ["blue", tk("Easy")],
          ["red", tk("Intermediate")],
          ["black", tk("Difficult")],
          ["park", tk("Snow parks")],
        ],
      },
      lift: {
        name: tk("Lifts"),
        icon: "lift",
        color: "#495057",
        indoor: false,
        subs: [
          ["gondola", tk("Gondolas")],
          ["chair", tk("Chairlifts")],
        ],
      },
      hut: {
        name: tk("Mountain food"),
        icon: "hut",
        color: "#c2410c",
        indoor: true,
        subs: [
          ["hut", tk("Ski huts")],
          ["restaurant", tk("Restaurants")],
          ["cafe", tk("Cafés")],
        ],
      },
      apres: {
        name: tk("Après-ski"),
        icon: "drinks",
        color: "#8f6208",
        indoor: true,
        subs: [
          ["bar", tk("Bars")],
          ["spa", tk("Spa & pools")],
        ],
      },
      rental: {
        name: tk("Rental & school"),
        icon: "snow",
        color: "#7a49c2",
        indoor: true,
        subs: [
          ["rental", tk("Rentals")],
          ["school", tk("Ski schools")],
          ["pass", tk("Ski passes")],
        ],
      },
      other: {
        name: tk("Off the slopes"),
        icon: "activity",
        color: "#0b7a69",
        indoor: false,
        subs: [
          ["sledge", tk("Sledging")],
          ["walk", tk("Winter walks")],
          ["town", tk("Town & shops"), "in"],
        ],
      },
    },
    fields: [
      { key: "km", label: tk("Length"), type: "number", unit: "km", cats: ["slope"] },
      { key: "top", label: tk("Top"), type: "number", unit: "m", cats: ["slope", "lift"] },
    ],
    filters: [{ key: "beginner", emoji: "🟢", label: tk("Beginner"), subs: ["green", "blue", "school"] }],
    ideas: [
      ["⛷️", tk("ski")],
      ["🚡", tk("lift")],
      ["🍲", tk("hut")],
      ["🍻", tk("après")],
      ["🛷", tk("sledge")],
      ["♨️", tk("spa")],
    ],
  },
};
/** The settings a template writes into trip/config ("city" goes back to the built-in defaults). */
export function presetConfig(name: string): Record<string, unknown> | null {
  const p = PRESETS[name];
  if (!p) return null;
  // (a template sets the whole shape: city also brings back the street map and walking distances)
  if (name === "city")
    return {
      preset: "city",
      base: null,
      categories: null,
      filters: null,
      quick: null,
      ideas: null,
      fields: null,
      mapStyle: null,
      travel: null,
    };
  return {
    preset: name,
    base: "none",
    categories: structuredClone(p.categories),
    filters: structuredClone(p.filters || []),
    quick: [...(p.quick || [])],
    ideas: structuredClone(p.ideas || []),
    fields: structuredClone(p.fields || []),
    travel: p.travel && p.travel !== "walk" ? p.travel : null,
    mapStyle: p.mapStyle || null,
  };
}
