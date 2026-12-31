// Larkmoor, once for each lane: its own port and its own database. `node serve.mjs 4`
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { DIR, fileOf, load, portOf, TODAY } from "./app.mjs";

const { openDb } = await load("server/db.ts"), { createApp } = await load("server/app.ts"), { seed } = await load("server/seed.ts");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
for (let lane = 1; lane <= Number(process.argv[2] ?? 1); lane++) {
  const db = openDb(fileOf(lane));
  if (!db.prepare("SELECT 1 FROM nights").get()) seed(db, TODAY);
  const app = createApp(db, () => TODAY);
  createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname.startsWith("/api")) {
      const chunks = []; for await (const c of req) chunks.push(c);
      const r = await app.fetch(new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    const file = /^\/assets\/[\w.-]+$/.test(url.pathname) ? url.pathname : "/index.html";
    try { res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(join(DIR, "web/dist", file))); }
    catch { res.writeHead(404).end(); }
  }).listen(portOf(lane), "127.0.0.1", () => console.log(`lane ${lane}: http://localhost:${portOf(lane)}`));
}
