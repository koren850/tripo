// The map without a connection, for the rest of the app: everything goes through this file.
//   mapFiles.ts     one file of the map, from this phone's saved copy or from the host; what is saved, and removing it
//   offlinePlan.ts  which area would be saved, and how big it is
//   offlineSave.ts  saving it
//   tileLetters.ts  which letters the names on a tile need
// Just looking at the map saves nothing: saving starts only when the person asks.
export { mapFile, removeMap, savedMap, setMapTrip, type Saved } from "./mapFiles";
export { areaTiles, covers, planAreas, type Area } from "./offlinePlan";
export { SaveError, saveArea, type Progress } from "./offlineSave";
export { letterBlocks, scanTile } from "./tileLetters";
