import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CASES } from "./interaction-cases.js";

const page = (id: string, body: string) =>
  `<!doctype html><html lang=en><meta charset=utf-8><title>${id}</title><body>` +
  `<script>function rec(v){const x=new XMLHttpRequest();x.open("POST","/rec?case=${id}",false);x.send(String(v))}</script>${body}</body></html>`;

export interface FixtureServer {
  url(caseId: string): string;
  origin: string;
  /** Same server under another site, so an iframe from it is out of process. */
  otherOrigin: string;
  /** Everything the page recorded for a case, oldest first. */
  records(caseId: string): string[];
  clear(caseId: string): void;
  close(): Promise<void>;
}

/** Serves the gauntlet pages and collects what they record. */
export async function startFixtureServer(extra: Record<string, string> = {}): Promise<FixtureServer> {
  const log = new Map<string, string[]>();
  let other = "";
  const server: Server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const id = u.searchParams.get("case") ?? "";
    const html = (body: string) => res.writeHead(200, { "content-type": "text/html" }).end(body);
    const rec = (v: string) => log.set(id, [...(log.get(id) ?? []), v]);
    if (u.pathname === "/rec") {
      let body = "";
      req.on("data", (d) => (body += d)).on("end", () => {
        rec(body);
        res.writeHead(204).end();
      });
      return;
    }
    if (u.pathname === "/slow") return void setTimeout(() => res.end("ok"), Number(u.searchParams.get("ms") ?? 500));
    if (u.pathname === "/never") return; // a response that never comes
    if (u.pathname === "/file") {
      // A download: its name, how slowly it comes, and whether it breaks off.
      const q = u.searchParams;
      // Chrome calls it a download only once it has seen enough of it.
      const fill = Number(q.get("fill") ?? 0);
      const name = q.get("name") ?? "report.csv";
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": q.get("length") ?? 8 + fill, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
      res.write("x".repeat(fill) + "a,b\n");
      if (q.has("break")) return void setTimeout(() => res.destroy(), 200);
      return void setTimeout(() => res.end("1,2\n"), Number(q.get("ms") ?? 0));
    }
    if (u.pathname === "/login") return void res.writeHead(302, { "set-cookie": ["sess=ada; HttpOnly; SameSite=Lax", "theme=dark; Max-Age=9999"], location: "/me" }).end();
    if (u.pathname === "/me") return void html(page(id, `<p>Cookies: ${(req.headers.cookie ?? "none").split("; ").sort().join(" ")}</p><p id=ls></p><script>ls.textContent = "Stored: " + localStorage.who; localStorage.who = "ada"</script>`));
    if (u.pathname === "/far.css") return void res.writeHead(200, { "content-type": "text/css" }).end("p{margin:0}");
    if (u.pathname === "/fail") return void res.writeHead(500).end("no");
    if (u.pathname === "/inner") return void html(page(id, `<button onclick="rec('hit')">Go</button>`));
    if (u.pathname === "/done") {
      rec("done");
      return void html(page(id, "Done"));
    }
    if (u.pathname in extra) return void html(page(u.pathname, extra[u.pathname]!.replaceAll("{{other}}", other)));
    const c = CASES.find((x) => `/case/${x.id}` === u.pathname);
    if (!c) return void res.writeHead(404).end();
    html(page(c.id, c.html.replaceAll("{{other}}", other)));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const { port } = server.address() as AddressInfo;
  other = `http://127.0.0.1:${port}`;
  const origin = `http://localhost:${port}`;
  return {
    origin,
    otherOrigin: other,
    url: (id) => `${origin}/case/${id}`,
    records: (id) => log.get(id) ?? [],
    clear: (id) => void log.delete(id),
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
