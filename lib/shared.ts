// The trip's shape, for the app (web/src) and the server (worker/) alike, in one place to import from: this file passes on
// what the files below hold.
//   languages.ts    language codes, which language a visitor gets, which texts are translated
//   trip-config.ts  the settings of a trip, and its own place fields
//   categories.ts   categories, icons, quick filters, kinds of stay
export * from "./languages.ts";
export * from "./trip-config.ts";
export * from "./categories.ts";
export { isDate } from "./util.ts";
