// Runs the sync once on your computer: `npm run sync`.

import { runSync } from "./sync.js";
import { logRun } from "./runLog.js";

const startedAt = new Date();
let totals, error;
try {
  totals = await runSync();
} catch (caught) {
  error = caught;
  console.log("Item sync failed: " + caught.message);
}
await logRun(startedAt, totals, error);
if (error) process.exit(1);
