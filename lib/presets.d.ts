// Types for lib/presets.js (used by the app).
import type { Sub } from "./shared";
export type PresetCategory = { name: string; icon: string; color: string; indoor: boolean; subs: Sub[]; about?: string };
export type Preset = { name: string; about: string; emoji: string; travel?: "walk" | "drive" | "hike"; quick?: string[]; mapStyle?: "topo";
  categories?: Record<string, PresetCategory>; fields?: import("./shared").TripField[]; filters?: { key: string; emoji: string; label: string; tags?: string[]; subs?: string[] }[]; ideas?: [string, string][] };
export const PRESETS: Record<string, Preset>;
export function presetConfig(name: string): Record<string, unknown> | null;
