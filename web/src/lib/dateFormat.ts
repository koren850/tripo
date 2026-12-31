// The formats for dates and times. Kept, because making one takes a slow phone about a millisecond, and the row of days
// alone needs fifty.
const formats = new Map<string, Intl.DateTimeFormat>();

/** How a language writes dates. timeZone undefined: the phone's, which may travel, so that one isn't kept. */
export function dateFormat(language: string, options: Intl.DateTimeFormatOptions & { timeZone: string | undefined }) {
  if (!options.timeZone) return new Intl.DateTimeFormat(language, options);
  const key = `${language} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.DateTimeFormat(language, options)));
  return format;
}
