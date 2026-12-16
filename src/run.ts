// Runs the sync once on your computer: `npm run sync`.
import { runOnce } from "./runOnce.ts";

const { error } = await runOnce();
if (error) process.exitCode = 1;
