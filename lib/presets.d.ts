// Types for lib/presets.js (used by the app).
import type { Sub } from "./shared";
export type PresetCategory = {
  name: string;
  icon: string;
  color: string;
  indoor: boolean;
  subs: Sub[];
  about?: string;
};
export type Preset = {
  name: string;
  about: string;
  emoji: string;
  travel?: "walk" | "drive" | "hike";
  quick?: string[];
  mapStyle?: "topo";
  categories?: Record<string, PresetCategory>;
  fields?: import("./shared").TripField[];
  filters?: { key: string; emoji: string; label: string; tags?: string[]; subs?: string[] }[];
  ideas?: [string, string][];
};
/** The templates, by the key that apply_template and presetConfig take. What an entry can hold: Preset in presets.d.ts. */
export const PRESETS: Record<string, Preset>;
/** The settings a template writes into trip/config ("city" goes back to the built-in defaults). */
export function presetConfig(name: string): Record<string, unknown> | null;
