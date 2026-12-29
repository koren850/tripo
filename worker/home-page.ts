// The page at "/" as a stranger, a search engine or an assistant gets it before the app starts: the app's page with a
// description, a preview for chats, and the words of lib/home.ts in it. A browser that is signed in here, to a trip or as
// the host, gets it without the words: they are not for it, and would flash up before its trips. Beside it robots.txt, sitemap.xml and llms.txt.
// Search engines may list this one page, and only when the host says so (PUBLIC_HOME, docs/OPERATIONS.md). Trips never:
// their pages are served without the Worker, with "noindex" (static/_headers).
import { BRAND } from "../lib/brand.ts";
import { HOME } from "../lib/home.ts";

const say = (text: string) => text.replaceAll("{app}", BRAND.name);
const escape = (text: string) =>
  say(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const TITLE = `${BRAND.name}: ${HOME.title.toLowerCase()}`;
/** What only crawlers may not ask for: nothing there is a page. */
const NOT_PAGES = ["/api/", "/t/", "/mcp"];
const LICENCE = "https://www.gnu.org/licenses/agpl-3.0.html";
/** The crawlers of AI assistants, by the names their makers give for robots.txt. "noindex" is a word for search
 *  engines, so these are told in robots.txt instead: nothing while the host keeps the site unlisted, and never an
 *  invitation. (Search engines have to be able to read those pages, or they would not see the "noindex".) */
const ASSISTANTS = [
  ...["GPTBot", "OAI-SearchBot", "ChatGPT-User"],
  ...["ClaudeBot", "Claude-SearchBot", "Claude-User"],
  ...["PerplexityBot", "Perplexity-User"],
  ...["Google-Extended", "Google-CloudVertexBot", "Applebot-Extended", "DuckAssistBot", "YouBot"],
  ...["meta-externalagent", "meta-externalfetcher", "meta-webindexer"],
  ...["Amazonbot", "Amzn-SearchBot", "Amzn-User"],
  ...["MistralAI-User", "MistralAI-Index", "MistralAI-Training"],
  ...["Bytespider", "CCBot", "AI2Bot"],
];

/** Whether the host wants the page at "/" to be found. */
const isPublic = (env: { PUBLIC_HOME?: string }) => /^(yes|true|1)$/i.test((env.PUBLIC_HOME || "").trim());

/** What the page is about, in the words of schema.org. */
function structured(site: string) {
  const website = { "@type": "WebSite", "@id": `${site}/#site`, name: BRAND.name, url: `${site}/` };
  const app = {
    "@type": "WebApplication",
    "@id": `${site}/#app`,
    name: BRAND.name,
    url: `${site}/`,
    description: say(HOME.lead),
    image: `${site}/social.png`,
    applicationCategory: "TravelApplication",
    operatingSystem: "Any",
    browserRequirements: "Requires JavaScript",
    inLanguage: ["en", "ar", "bn", "de", "es", "fr", "he", "hi", "id", "pt", "ru", "sk", "uk", "ur", "zh"],
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
    license: LICENCE,
    sameAs: BRAND.source,
    featureList: HOME.features.map(([what, how]) => `${what}: ${say(how)}`),
  };
  const questions = {
    "@type": "FAQPage",
    "@id": `${site}/#questions`,
    mainEntity: HOME.questions.map(([question, answer]) => ({
      "@type": "Question",
      name: say(question),
      acceptedAnswer: { "@type": "Answer", text: say(answer) },
    })),
  };
  // "<" is written as \u003c, so that no text can end the script element
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [website, app, questions] }).replaceAll(
    "<",
    "\\u003c",
  );
}

/** What goes into the page's head. @param site its address, without a slash at the end */
const head = (
  site: string,
  open: boolean,
) => `<meta name="robots" content="${open ? "index,follow,max-image-preview:large" : "noindex,nofollow"}" />
    <meta name="description" content="${escape(HOME.lead)}" />
    <link rel="canonical" href="${site}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escape(BRAND.name)}" />
    <meta property="og:title" content="${escape(TITLE)}" />
    <meta property="og:description" content="${escape(HOME.lead)}" />
    <meta property="og:url" content="${site}/" />
    <meta property="og:image" content="${site}/social.png" />
    <meta property="og:image:width" content="1280" />
    <meta property="og:image:height" content="640" />
    <meta property="og:image:alt" content="${escape(`${BRAND.name}, a yellow hippo with red headphones`)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${structured(site)}</script>`;

/** The words, with the same marks as Intro.tsx, Toy.tsx and Logo in Tripo.tsx, so that nothing jumps when the app
 *  takes over. */
const words = () => `<div class="homepage wide" id="before-app">
      <header class="homebar"><a href="/#trips" draggable="false"><svg class="logo" viewBox="0 0 1130 310" role="img" aria-label="${escape(BRAND.name)}"><image href="/tripo.svg" x="-6" y="-6" width="328" height="328" /><use href="/word.svg#word" /></svg></a></header>
      <main class="welcome">
        <div class="hero">
          <div class="intro"><div class="toy"><img src="/tripo.svg" alt="" width="200" height="200" draggable="false" /></div><h1>${escape(HOME.title)}</h1><p class="lead">${escape(HOME.lead)}</p></div>
          <div class="introwait"></div>
        </div>
        <div class="shots">${HOME.shots.map(([name, shows]) => `<img src="/shot-${name}.webp" alt="${escape(shows)}" width="480" height="1039" draggable="false" />`).join("")}</div>
        <section class="features"><h2>${escape(HOME.featuresTitle)}</h2><ul>${HOME.features.map(([what, how]) => `<li><i aria-hidden="true"></i><h3>${escape(what)}</h3><p>${escape(how)}</p></li>`).join("")}</ul></section>
        <section class="questions"><h2>${escape(HOME.questionsTitle)}</h2>${HOME.questions.map(([question, answer]) => `<details><summary><h3>${escape(question)}</h3></summary><p>${escape(answer)}</p></details>`).join("")}</section>
      </main>
    </div>`;

/** The app's page with the words in it, or only with its head. page: dist/index.html. */
const fillPage = (page: string, site: string, open: boolean, withWords: boolean) =>
  page
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(TITLE)}</title>`)
    .replace(/<meta name="robots"[^>]*>/, () => head(site, open))
    .replace('<div id="root"></div>', (root) => (withWords ? `<div id="root">${words()}</div>` : root));

/** Whether the browser carries a sign-in cookie of this site (cookieName and HOST_COOKIE in lib/ids.ts), working or
 *  not. */
const hasSignIn = (req: Request) => /(^|;)\s*__Host-tm_/.test(req.headers.get("Cookie") || "");

const robots = (site: string, open: boolean) =>
  [
    ...ASSISTANTS.map((name) => `User-agent: ${name}`),
    ...(open ? ["Allow: /", ...[...NOT_PAGES, "/join/"].map((path) => `Disallow: ${path}`)] : ["Disallow: /"]),
    "",
    "User-agent: *",
    "Allow: /",
    ...NOT_PAGES.map((path) => `Disallow: ${path}`),
    ...(open ? ["", `Sitemap: ${site}/sitemap.xml`] : []),
    "",
  ].join("\n");

const sitemap = (site: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc></url></urlset>
`;

/** The same words for assistants, as Markdown (llmstxt.org). */
const llms = (site: string) => `# ${BRAND.name}

> ${say(HOME.lead)}

The trips on this site are private: nothing about them can be read without an invitation.

## ${HOME.featuresTitle}

${HOME.features.map(([what, how]) => `- **${what}:** ${say(how)}`).join("\n")}

## ${HOME.questionsTitle}

${HOME.questions.map(([question, answer]) => `### ${say(question)}\n\n${say(answer)}`).join("\n\n")}

## Pages

- [${BRAND.name}](${site}/): open a trip, or read what the app does
- [Source code](${BRAND.source}): the code and the guides, also for running your own copy (AGPL-3.0)
`;

/** The answer for an address of this file, or null when it is none. */
export async function homePage(
  req: Request,
  env: { ASSETS: { fetch: (req: Request) => Promise<Response> }; PUBLIC_HOME?: string },
) {
  const { pathname: path, origin: site } = new URL(req.url);
  const open = isPublic(env);
  const headers = {
    "Cache-Control": "public, max-age=0, must-revalidate",
    ...(open ? { "X-Robots-Tag": "all" } : {}),
  };
  const send = (body: string, type: string) =>
    new Response(body, { headers: { ...headers, "Content-Type": `${type}; charset=utf-8` } });
  if (path === "/") {
    const page = await env.ASSETS.fetch(new Request(`${site}/`)); // (without the browser's If-None-Match: the page is needed whole)
    if (!page.ok) return page;
    const known = hasSignIn(req);
    const answer = send(fillPage(await page.text(), site, open, !known), "text/html");
    if (known) answer.headers.set("Cache-Control", "private, no-cache");
    answer.headers.set("Vary", "Cookie"); // two versions: nobody gets the other one from a cache
    return answer;
  }
  if (path === "/robots.txt") return send(robots(site, open), "text/plain");
  if (path === "/sitemap.xml" && open) return send(sitemap(site), "application/xml");
  if (path === "/llms.txt" && open) return send(llms(site), "text/plain");
  return null;
}
