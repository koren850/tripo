// Types for lib/tiles.js (used by the app).
type Bounds = [[number, number], [number, number]];
type Offline = { bounds: Bounds; minZoom?: number; maxZoom?: number } | null | undefined;
export const MAX_OFFLINE_TILES: number;
export function offlineTiles(o: Offline): [number, number, number][];
export function countTiles(o: Offline): number;
export function mediaUrls(offline: Offline, imgs: unknown[], gallery?: unknown[], style?: string): Record<string, string>;
export const MAP_STYLES: Record<string, string>;
export function tileName(z: number, x: number, y: number, style?: string): string;
