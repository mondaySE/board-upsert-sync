// The web server monday code runs. It has one address, called by the scheduled job.
// On monday code, a scheduled job sends a request to /mndy-cronjob/item-sync on a timer
// (every 5 minutes, say), and the server runs the sync.
// Docs: https://developer.monday.com/apps/docs/schedule-cron-jobs-in-monday-code

import http from "node:http";
import { runSync } from "./sync.js";
import { logRun } from "./runLog.js";

const server = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/mndy-cronjob/item-sync") {
    res.writeHead(req.url === "/" ? 200 : 404).end(req.url === "/" ? "ok" : "not found");
    return;
  }
  console.log("Item sync started");
  const startedAt = new Date();
  let totals, error;
  try {
    totals = await runSync();
    console.log("Item sync finished: rows " + totals.rows + ", changed " + totals.changed + ", failed " + totals.failed);
  } catch (caught) {
    error = caught;
    console.log("Item sync failed: " + caught.message);
  }
  await logRun(startedAt, totals, error); // one line on the Sync Runs board; never throws
  res.writeHead(error ? 500 : 200).end(error ? "failed" : "done");
});

// monday code tells the server which port to use through PORT. 8080 is the fallback.
server.listen(process.env.PORT || 8080, () => console.log("Listening on port " + (process.env.PORT || 8080)));
