// "5 min ago": for sign-ins, meeting points and the like.
import { locale, t, tn } from "../i18n";

/** How long ago, in words. */
export const ago = (ms?: number | null) => {
  if (!ms) return t("never");
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 2) return t("just now");
  if (minutes < 60) return tn(minutes, "{n} min ago", "{n} min ago");
  if (minutes < 24 * 60) return tn(Math.round(minutes / 60), "{n} h ago", "{n} h ago");
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(new Date(ms));
};
