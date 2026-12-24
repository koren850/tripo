// Tables whose keys come from data: from people, from files, from a trip's settings.

/** What a table holds under a key that comes from data. (o[k] alone also finds what every object has: "constructor".) */
export const own = <T>(o: Record<string, T>, k: unknown): T | undefined =>
  typeof k === "string" && Object.hasOwn(o, k) ? o[k] : undefined;
