// GET /t/<id>/manifest.webmanifest: for installing the trip as an app. It stands beside the API, not under it, so it is not
// in ROUTES: worker/trip/object.js answers it after checking who asks, because it says the trip's name.
import { BRAND } from "../../lib/brand.js";

/** @param {number} size @param {"any" | "maskable"} purpose */
const icon = (size, purpose) => ({
  src: `/icon-${purpose === "maskable" ? "maskable-" : ""}${size}.png`,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose,
});
/**
 * The installed app: its name is the trip's. The id never changes, so a new address is not a second app.
 * @param {{tripId: string, slug?: string, config: any}} trip slug: its address, if it is listed
 */
export function manifestOf({ tripId, slug, config }) {
  const page = slug ? `/${slug}/` : "/";
  const name = config.title || BRAND.name;
  return Response.json(
    {
      id: `/t/${tripId}/`,
      name,
      short_name: (config.city || name).slice(0, 12),
      start_url: page,
      scope: page,
      display: "standalone",
      background_color: "#0C6B74",
      theme_color: "#0C6B74",
      icons: [icon(192, "any"), icon(512, "any"), icon(512, "maskable")],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-cache" } },
  );
}
