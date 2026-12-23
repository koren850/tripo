// TEMPORARY: fails on purpose, to see that a new file is run and that its pictures and logs are kept.
import { done, ok, open, sampleTrip } from "./helpers.mjs";
const D = await open(await sampleTrip(), "ben");
ok("fails on purpose", false);
await D.ctx.close();
await done();
