// Stands in for node:sqlite, which the Workers runtime does not have: auth-helpers.mjs uses the object's storage instead.
export class DatabaseSync {
  constructor() {
    throw new Error("not in the Workers runtime");
  }
}
