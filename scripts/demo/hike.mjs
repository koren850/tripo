// The second invented trip, only for the pictures in the README and the guides: three friends walk from hut to hut in the
// Dolomites, on day 2 of 5. The huts, paths and numbers are made up: not for walking. Only the mountains are real.
import { presetConfig } from "../../lib/presets.js";
import { PEOPLE, day } from "./trip.mjs";

const template = Object.fromEntries(Object.entries(presetConfig("nature") || {}).filter(([, v]) => v !== null));
const trail = (level, km, ascent, hours, loop = false) => ({ level, km, ascent, hours, ...(loop ? { loop } : {}) });
const ALL = ["anna", "ben", "noor"];

/** As in trip.mjs: [id, picture, latitude, longitude, the rest]. */
const PLACES = [
  ["three-marmots", "cabin", 46.5722, 11.7790, { name: "Three Marmots hut", cat: "stay", stayType: "hut", guests: ALL, nights: [-1, 0], about: "The first night. Soup, bunks and a stove.", tips: "Boots stay at the door." }],
  ["fog-hut", "cabin", 46.5935, 11.8265, { name: "Fog hut", cat: "stay", stayType: "hut", guests: ALL, nights: [0, 1], about: "Tonight's beds. The view comes and goes.", tips: "Bring cash: there is no signal for cards." }],
  ["crooked-moon", "cabin", 46.6130, 11.8560, { name: "Crooked Moon hut", cat: "stay", stayType: "hut", guests: ALL, nights: [1, 2], about: "Small, wooden, a little crooked." }],
  ["last-coffee", "cabin", 46.6040, 11.9050, { name: "Last Coffee hut", cat: "stay", stayType: "hut", guests: ALL, nights: [2, 3], about: "The last hut before the valley. It has a real coffee machine." }],
  ["marmot-path", "mountain", 46.5760, 11.7930, { name: "Marmot path", cat: "trail", sub: "day", short: "Day 2: over the meadows to the Fog hut", must: true, extra: trail("moderate", 8.4, 620, 4), about: "Slowly up through the meadows, then along the rocks.", tips: "The last water is at the wooden trough.", tags: ["outdoor", "free"], want: ALL, plan: [0, "08:30"], more: ["lake"] }],
  ["long-ridge", "mountain", 46.5990, 11.8370, { name: "The long ridge", cat: "trail", sub: "ridge", short: "Day 3: high all day", must: true, extra: trail("hard", 13.2, 940, 6.5), about: "Wide views on both sides. Not in a storm.", tips: "Start early: clouds come after lunch.", tags: ["outdoor", "free"], want: ["ben", "noor"], plan: [1, "07:30"] }],
  ["old-shepherds-way", "mountain", 46.6120, 11.8740, { name: "Old shepherds' way", cat: "trail", sub: "day", short: "Day 4: down, up, and down again", extra: trail("moderate", 9.6, 480, 4.5), about: "Past two stone huts and many sheep.", tags: ["outdoor", "free"], want: ["anna"], plan: [2, "09:00"] }],
  ["lake-round", "lake", 46.5865, 11.8130, { name: "Once around the lake", cat: "trail", sub: "loop", short: "An easy hour after the climb", extra: trail("easy", 3.1, 60, 1, true), about: "Flat, quiet, good for tired legs.", tags: ["easy", "outdoor", "free"], want: ["anna", "noor"] }],
  ["whistle-peak", "mountain", 46.5895, 11.7990, { name: "Whistle peak", cat: "peak", sub: "summit", short: "A short detour, a big view", extra: { level: "moderate", ascent: 310 }, about: "A wooden cross and a tin with a book to sign.", tags: ["outdoor", "free"], want: ["ben"] }],
  ["sunrise-rock", "mountain", 46.6040, 11.8290, { name: "Sunrise rock", cat: "peak", sub: "sunrise", short: "Ten minutes from the hut", extra: { level: "easy", ascent: 40 }, about: "Flat enough for three and a thermos.", tags: ["easy", "outdoor", "free"], want: ["noor", "anna"] }],
  ["cold-toe-lake", "lake", 46.5840, 11.8290, { name: "Cold Toe lake", cat: "water", sub: "swim", short: "Swimming, for the brave", about: "Green, clear and very cold.", tags: ["water", "outdoor", "free"], want: ["ben", "anna"] }],
  ["wooden-trough", "lake", 46.5815, 11.8010, { name: "The wooden trough", cat: "water", sub: "spring", short: "The last water before the hut", about: "Fill every bottle here.", tags: ["drinking water", "outdoor", "free"], done: true }],
  ["thin-waterfall", "lake", 46.6210, 11.8420, { name: "The thin waterfall", cat: "water", sub: "fall", short: "Best after rain", about: "You hear it before you see it.", tags: ["water", "outdoor", "free"] }],
  ["cheese-farm", "cabin", 46.5680, 11.8070, { name: "Bell cheese farm", cat: "hut", sub: "food", short: "Dumplings and a cow named Greta", about: "Lunch on benches in the sun.", hours: "Daily 10:00–17:00", tags: ["outdoor"], want: ALL }],
  ["pine-forest", "garden", 46.6150, 11.9010, { name: "The whispering pines", cat: "nature", sub: "forest", short: "Shade on the last day", about: "Soft ground and the smell of resin.", tags: ["outdoor", "free"] }],
  ["valley-parking", "market", 46.5570, 11.7650, { name: "Parking at the trailhead", cat: "practical", sub: "parking", short: "The car waits here", about: "Five days, paid at the machine.", tags: ["outdoor"], done: true }],
  ["valley-lift", "tram", 46.5625, 11.7850, { name: "The slow chairlift", cat: "practical", sub: "lift", short: "Saves 400 metres of climbing", about: "Runs until five.", hours: "Daily 8:30–17:00", tags: ["outdoor"] }],
];

export const HIKE = {
  people: PEOPLE.filter(([id]) => ALL.includes(id)),
  places: PLACES,
  brief: `**Five days, four huts.** Everything in this trip is made up: don't walk by it.

## To do
- Save the map before we leave the valley
- Pack: sleeping bag liners, cash, a real hiking map`,
  config: (now) => ({
    ...template, title: "Hut to hut", city: "Dolomites", start: day(now, -1), end: day(now, 3), tz: "Europe/Rome", color: "#237433",
    center: { lat: 46.5910, lng: 11.8300 }, bounds: [[46.45, 11.60], [46.72, 12.05]], offline: { bounds: [[46.550, 11.750], [46.630, 11.920]] },
  }),
};
