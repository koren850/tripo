// Shared between the drawer and the map: how much of the screen the drawer covers right now.
export const WIDE = 860;
export const isWide = () => innerWidth >= WIDE;
let visible = 0;
export const sheetVisible = () => (isWide() ? 0 : visible);
export const setSheetVisible = (v: number) => { visible = v; };
export const visFor = (snap: number, sheetH: number, closed: number) =>
  snap >= 2 ? sheetH : snap <= 0 ? closed : Math.min(sheetH, Math.max(140, Math.round(innerHeight * 0.5)));
