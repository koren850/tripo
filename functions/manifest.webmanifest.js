// The home-screen app's name comes from the trip settings (trip/config title and city).
export async function onRequestGet({ env }) {
  let c = {};
  try { c = JSON.parse((await env.DB.prepare("SELECT data FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0").first())?.data || "{}"); } catch {}
  const name = c.title || "Trip map", short = (c.city || name).slice(0, 12);
  // The logo (design/logo.mjs): plain for launchers that show it as is, "maskable" (inside the safe circle) for Android's shapes.
  const icons = [...[192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose: "any" })),
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }];
  return new Response(JSON.stringify({ name, short_name: short, start_url: "/", scope: "/", display: "standalone", background_color: "#0f6e5c", theme_color: "#14202b", icons }),
    { headers: { "content-type": "application/manifest+json", "Cache-Control": "private, max-age=300" } });
}
