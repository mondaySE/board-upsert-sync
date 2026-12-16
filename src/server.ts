// The web server monday code runs; the scheduled job calls POST /mndy-cronjob/item-sync.
import http from "node:http";
import { runOnce } from "./runOnce.ts";

const port = Number(process.env.PORT ?? 8080);

const server = http.createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/mndy-cronjob/item-sync") {
    response.writeHead(request.url === "/" ? 200 : 404).end(request.url === "/" ? "ok" : "not found");
    return;
  }
  console.log("Item sync started");
  const { result, error } = await runOnce();
  if (result) console.log(`Item sync finished: rows ${result.rows}, changed ${result.changed}, failed ${result.failed}`);
  response.writeHead(error ? 500 : 200).end(error ? "failed" : "done");
});

server.listen(port, () => console.log(`Listening on port ${port} (Node ${process.version})`));
