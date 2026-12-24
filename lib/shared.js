// The trip's shape, for the app (web/src) and the server (worker/) alike, in one place to import from: this file passes on
// what the files below hold. Types: lib/shared.d.ts.
//   languages.js    language codes, which language a visitor gets, which texts are translated
//   trip-config.js  the settings of a trip, and its own place fields
//   categories.js   categories, icons, quick filters, kinds of stay
export * from "./languages.js";
export * from "./trip-config.js";
export * from "./categories.js";
export { isDate } from "./util.js";
