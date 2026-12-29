// The product's name, written once: change it here (and in package.json and wrangler.jsonc).
export const BRAND: { name: string; slug: string; source: string } = {
  name: "Tripopotamus", // as shown to people (page titles, the manifest, the connector)
  slug: "tripopotamus", // for machines: the connector's server name, file names, the User-Agent
  // Where the code of this site is. The licence (AGPL-3.0) asks for it: whoever runs a changed copy puts the address of
  // their own code here.
  source: "https://github.com/koren850/tripo",
};
