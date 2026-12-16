// Runs the sync once and logs it to the Sync Runs board; used by both the server and `npm run sync`.
import { logRun } from "./runLog.ts";
import { runSync } from "./sync.ts";
import type { SyncResult } from "./types.ts";

export async function runOnce(): Promise<{ result?: SyncResult; error?: unknown }> {
  const startedAt = new Date();
  try {
    const result = await runSync();
    await logRun(startedAt, result);
    return { result };
  } catch (error) {
    console.log(`Item sync failed: ${error instanceof Error ? error.message : String(error)}`);
    await logRun(startedAt, undefined, error);
    return { error };
  }
}
