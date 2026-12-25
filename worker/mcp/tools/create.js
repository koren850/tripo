// The tools of the whole site: the list of trips, and making one. They run in the Registry (worker/mcp/site.js).
import { presetConfig } from "../../../lib/presets.js";
import { reachOf, union } from "../../../lib/area.js";
import { distanceM } from "../../../lib/geo.js";
import { LIMITS, TEMPLATES } from "../../../lib/schema.js";
import { checkTripConfig, ownName } from "../../../lib/shared.js";
import { findPlaces } from "../../find.js";
import { makeTrip, tripIdFrom } from "../../host/trips.js";
import { tripObject } from "../../router.js";
import { otherLanguages } from "../../trip/site-assistant.js";
import { answer, answerWithTripData, errorAnswer } from "../common.js";
/** @typedef {import("../../../lib/photon.js").Found} Found @typedef {import("../../../lib/geo.js").LatLng} LatLng */
/** @typedef {import("../site.js").SiteCtx} SiteCtx @typedef {import("../common.js").Answer} Answer */
/** @typedef {Omit<import("../common.js").Tool, "run"> & {run: (args: any, ctx: SiteCtx) => Answer | Promise<Answer>}} SiteTool */

const MAX_DESTINATIONS = 5;
const MAX_TRAVELLERS = 40;
const MAX_LANGUAGES = 10;
const NEW_TRIPS = { max: 30, minutes: 24 * 60 }; // trips that one assistant may ask for
/** What the search calls a town, a region or a country. */
const AREAS = new Set(["city", "district", "locality", "county", "state", "country"]);

/** The trips this assistant may use: those it made, or all; not the deleted ones. The newest first. @param {SiteCtx} ctx */
export const tripsOf = ({ registry, assistant }) =>
  registry
    .trips()
    .filter((trip) => trip.status !== "deleted" && (assistant.all_trips || trip.made_by === assistant.id));

const pageOf = (ctx, slug) => `${new URL(ctx.url).origin}/${slug}/`;

/* ---------- create_trip: what was sent ---------- */
/** What is wrong with the arguments that the trip's settings don't check, or null. */
function wrongTrip({ name, destinations, center, brief, travellers, languages, template }) {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60) return "name: 1 to 60 characters";
  if (template !== undefined && !TEMPLATES.includes(template)) return `template: one of ${TEMPLATES.join(", ")}`;
  if (!isTexts(destinations, MAX_DESTINATIONS, 100))
    return `destinations: 1 to ${MAX_DESTINATIONS} towns, regions or countries, the first one first, e.g. ["Lisbon, Portugal"]`;
  if (center !== undefined && checkTripConfig({ center })) return "center: {lat, lng}";
  if (travellers !== undefined && !isTexts(travellers, MAX_TRAVELLERS, 40, 0))
    return `travellers: up to ${MAX_TRAVELLERS} names`;
  if (
    languages !== undefined &&
    !(Array.isArray(languages) && languages.length <= MAX_LANGUAGES && otherLanguages(languages))
  )
    return `languages: up to ${MAX_LANGUAGES} language codes, e.g. ["he", "pt-BR"]`;
  if (brief !== undefined && (typeof brief !== "string" || brief.length > LIMITS.docChars / 2)) return "brief: a text";
  return null;
}
const isTexts = (value, most, length, least = 1) =>
  Array.isArray(value) &&
  value.length >= least &&
  value.length <= most &&
  value.every((text) => typeof text === "string" && !!text.trim() && text.trim().length <= length);

/* ---------- create_trip: where it goes ---------- */
const FAR_M = 300_000; // from where the assistant says it is: then it is another place of the same name
/** Look the destinations up. Of the hits the first that is a town, a region or a country ("Porto" is also a café), and near
 *  `center` for the first destination. What isn't found doesn't stop the trip, as long as there is one position to begin with.
 *  @param {string[]} names @param {LatLng | undefined} center @param {string} [server] see findPlaces
 *  @returns {Promise<{places: Found[], missed: string[], message?: undefined} | {message: string}>} */
async function lookUp(names, center, server) {
  /** @type {Found[]} */ const places = [];
  const missed = [];
  let isDown = false;
  for (const [i, name] of names.entries()) {
    const near = i ? undefined : center;
    const looked = isDown ? { problem: "busy" } : await findPlaces(name, { lang: "en", near, server });
    isDown = "problem" in looked;
    const hits = "found" in looked ? looked.found.filter((hit) => !near || distanceM(near, hit) < FAR_M) : [];
    const place = hits.find(({ kind }) => AREAS.has(kind || "")) || hits.find((hit) => hit.bounds) || hits[0];
    if (place) places.push(place);
    else missed.push(name);
    if (!place && near) places.push({ name: name.split(",")[0].trim(), address: "", ...near });
  }
  if (places.length) return { places, missed };
  const why = isDown ? "The place search can't be asked right now" : `Nothing found for "${missed.join('", "')}"`;
  return { message: `${why}, so nothing was made. Send center {lat, lng}: about where the first destination is` };
}
/** The map of a trip to these places: it starts at the first, and holds them all. @param {Found[]} places @param {boolean} isWide */
function mapOf(places, isWide) {
  const reaches = places.map((place) => reachOf(place, isWide));
  return { center: reaches[0].center, bounds: reaches.map((reach) => reach.bounds).reduce(union) };
}

/** The settings of the new trip. @param {any} args @param {Found[]} places */
function configOf(args, places) {
  const preset = Object.fromEntries(
    Object.entries(presetConfig(args.template || "city") || {}).filter(([, value]) => value !== null),
  );
  const travel = args.travel ?? preset.travel;
  const { start, end, tz, units, color, city } = args;
  const names = places.map((place) => place.name).join(", ");
  const sent = { start, end, tz, units, color, travel, city: city ?? (names.slice(0, 60) || undefined) };
  return {
    ...preset,
    ...Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== undefined && value !== null)),
    ...mapOf(places, travel === "drive"),
    // The trip is this assistant's to set up. Its owner can take both away in the app.
    assistant: { delete: true, settings: true },
  };
}

/* ---------- create_trip: making it ---------- */
/** Make it, under an id that comes from its name and first day: when the call is sent again (its answer got lost), the trip
 *  it made is found, not a second one made. One that was deleted since doesn't count.
 *  @param {SiteCtx} ctx @param {Omit<Parameters<typeof makeTrip>[1], "id" | "now">} trip */
async function make({ registry, assistant, now }, trip) {
  const words = [assistant.id, trip.title.toLowerCase(), trip.config.start || ""].join("\n");
  for (let n = 1; ; n++) {
    const id = await tripIdFrom(`${words}\n${n}`);
    if (registry.trip(id)?.status === "deleted") continue;
    const made = await makeTrip(registry, { ...trip, id, now });
    if ("error" in made && made.error === "trip_deleted" && n < 20) continue;
    return { id, made };
  }
}

/** @type {Record<string, SiteTool>} */
export const creating = {
  create_trip: {
    kind: { title: "Make a trip", adds: true, web: true },
    description:
      "Make a new trip with its map, dates, people, languages and brief, all in one call. It looks the destinations up itself. Call it once per trip: the same name and first day again finds the trip that is there and makes no second one. The answer has the trip's address (send it as `trip` to every other tool), a link for its owner, and what you need to know to add places.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: 'what the trip is called, up to 60 characters, e.g. "Lisbon with friends"',
        },
        destinations: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: MAX_DESTINATIONS,
          description:
            'towns, regions or countries, with the country, in the order of the trip, e.g. ["Lisbon, Portugal", "Porto, Portugal"]',
        },
        start: { type: "string", description: "first day, YYYY-MM-DD" },
        end: { type: "string", description: "last day, YYYY-MM-DD" },
        tz: { type: "string", description: 'the time zone there, e.g. "Europe/Lisbon": always send it' },
        template: {
          type: "string",
          enum: TEMPLATES,
          description:
            "city (default), nature (hiking), road (road trip), beach (beach & family) or ski: the kinds of places and the map",
        },
        travel: {
          type: "string",
          enum: ["walk", "drive", "hike"],
          description: "only to differ from the template: how distances are shown",
        },
        units: { type: "string", enum: ["km", "mi"], description: "km by default" },
        color: {
          type: "string",
          description: '"#rrggbb", the colour of its cover; leave it out unless the user cares',
        },
        owner: {
          type: "string",
          description: "the user's own name, as the others call them. They become the trip's owner",
        },
        travellers: {
          type: "array",
          items: { type: "string" },
          maxItems: MAX_TRAVELLERS,
          description:
            "the names of the others who travel (not the owner). The owner sends them their invitations from the app",
        },
        languages: {
          type: "array",
          items: { type: "string" },
          maxItems: MAX_LANGUAGES,
          description:
            'language codes that the travellers read, the owner\'s first, e.g. ["he", "en"]. English is always there',
        },
        brief: {
          type: "string",
          description:
            "in English: what you know of flights, stays, bookings, taste, budget, who comes with children, and to-dos",
        },
        city: {
          type: "string",
          description: "how the place is called on the trip's card; by default the destinations' names",
        },
        center: {
          type: "object",
          description:
            "{lat, lng}: about where the first destination is, from what you know. Always send it: it tells places of the same name apart, and the trip can be made even when the place search doesn't answer",
        },
      },
      required: ["name", "destinations"],
    },
    async run(args, ctx) {
      const { registry, assistant, now } = ctx;
      const anywhere = { name: "x", address: "", lat: 0, lng: 0 }; // the rest is checked before anybody is asked
      const wrong = wrongTrip(args) || checkTripConfig(configOf(args, [anywhere]));
      if (wrong) return errorAnswer(`${wrong}. Nothing was made`);
      if (!registry.mayTry(`create ${assistant.id}`, now, NEW_TRIPS))
        return errorAnswer(`rate_limited: at most ${NEW_TRIPS.max} new trips a day`);
      const looked = await lookUp(args.destinations, args.center, registry.vars.PHOTON_URL);
      if (!("places" in looked)) return errorAnswer(looked.message);
      if (!ctx.isStillHere()) return errorAnswer("unauthorized: this assistant was disconnected; nothing was made");
      const { places, missed } = looked;

      const languages = args.languages || [];
      const others = otherLanguages(languages) || [];
      const { id, made } = await make(ctx, {
        title: args.name.trim(),
        owner: args.owner ?? "Owner",
        lang: languages[0] ?? "en",
        config: configOf(args, places),
        start: {
          assistant: { id: assistant.id, name: assistant.name },
          brief: args.brief?.trim(),
          travellers: args.travellers,
          languages: others,
        },
      });
      const slug = registry.trip(id)?.slug;
      if ("error" in made) {
        if (made.error !== "exists" || !slug)
          return errorAnswer(`${made.error}: ${made.message || "nothing was made"}`);
        return answer(
          { trip: slug, address: pageOf(ctx, slug), isNew: false },
          "This trip was made before and its owner is in it, so nothing was changed. Go on with it (get_instructions, list_places), or send another name to make a new one.",
        );
      }
      const how = await instructionsOf(ctx, id);
      return answer(
        {
          trip: made.slug,
          isNew: made.isNew,
          address: pageOf(ctx, made.slug),
          ownerLink: `${new URL(ctx.url).origin}/join/${made.token}`,
          ownerLinkWorksUntil: new Date(made.expires_at).toISOString(),
          map: places.map(({ name, address, region, lat, lng, kind }) => ({ name, address, region, lat, lng, kind })),
          ...(missed.length ? { notFoundOnMap: missed } : {}),
          ...(others.length ? { languages: others.map((code) => `${ownName(code)} (${code})`) } : {}),
        },
        !made.isNew &&
          "This trip was there already, so its settings were not changed. The owner's earlier link stopped working; this is the new one.",
        "ownerLink is for the user alone: whoever opens it first becomes the trip's owner. Show it to them and send it nowhere else. It works once. On their phone it opens the trip and asks them to create a passkey.",
        "Check map: if it is another place of that name, correct it with update_trip_config (center, bounds, city).",
        missed.length > 0 &&
          "notFoundOnMap: the search didn't know these or didn't answer, so the map may not reach that far. Set bounds with update_trip_config.",
        how,
      );
    },
  },
  list_trips: {
    kind: { title: "List trips", reads: true },
    description:
      "The trips on this site that you may work on, the newest first: their address (the `trip` argument of the other tools), name, and whether they are archived (then they can only be read).",
    inputSchema: { type: "object", properties: {} },
    run(_args, ctx) {
      const trips = tripsOf(ctx).map((trip) => ({
        trip: trip.slug,
        name: trip.name,
        address: pageOf(ctx, trip.slug),
        ...(trip.status === "archived" ? { archived: true } : {}),
        ...(trip.made_by === ctx.assistant.id ? { madeByYou: true } : {}),
      }));
      return answerWithTripData(
        { trips },
        !ctx.assistant.all_trips &&
          "Only trips that you made. The site's admin can let you work on the others too, on the Admin page.",
      );
    },
  },
};

/** What get_instructions says of the new trip, so that nobody has to ask. @param {SiteCtx} ctx @param {string} id */
async function instructionsOf({ registry, assistant, url }, id) {
  const call = { assistant: { id: assistant.id, name: assistant.name }, tool: "get_instructions", args: {}, url };
  const said = await tripObject(registry.vars, id)
    .assistantCall(call)
    .catch(() => null);
  return said && !said.isError ? said.content[0].text : "Call get_instructions next: it says how to add places.";
}
