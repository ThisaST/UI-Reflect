import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** What can be wrong with the page: each is a bug a test should catch. */
export const BUGS = ["deaf", "silent", "wrong", "refused", "covered", "wide", "late"] as const;

const team = (bug: string) => `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Team</title>
<style>body{font:16px/1.5 sans-serif;margin:16px;color:#111;background:#fff}input,button{font:inherit;padding:10px 14px;margin:6px 0}
${bug === "wide" ? "h1{width:700px;background:#eee}" : ""}
${bug === "covered" ? "#veil{position:fixed;inset:0;background:#fffc}" : ""}</style>
<h1>Team</h1><p id=n>1 member</p><ul id=list aria-label=Members><li>ada@example.com</li></ul>
<label>Email <input id=email type=email></label><br><button id=send>Send invite</button><p role=status id=s></p><div id=veil></div>
<script>send.onclick=async()=>{
  if("${bug}"==="deaf")return;
  const r=await fetch("/api/invite${bug === "refused" ? "?no" : ""}",{method:"POST",body:email.value});
  if(!r.ok)return console.error("could not invite "+email.value);
  await new Promise(r=>setTimeout(r,${bug === "late" ? 4000 : 100}));
  s.textContent="Invite sent";
  if("${bug}"==="silent")return;
  const li=document.createElement("li");li.textContent="${bug}"==="wrong"?"ada@example.com":email.value;list.append(li);n.textContent=list.children.length+" members";
}</script></html>`;

const page = (body: string) => `<!doctype html><html lang=en><meta charset=utf-8><title>x</title><style>body{font:16px sans-serif}</style>${body}</html>`;

export async function startSite(): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const html = (body: string, status = 200, head = {}) => void res.writeHead(status, { "content-type": "text/html", ...head }).end(body);
    const who = /who=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
    if (u.pathname === "/team") return html(team(u.searchParams.get("bug") ?? ""));
    if (u.pathname === "/api/invite") return void req.resume().on("end", () => res.writeHead(u.search ? 500 : 204).end());
    // A session cookie, as most logins are.
    if (u.pathname === "/login") return html("", 302, { "set-cookie": "who=ada; HttpOnly", location: "/me" });
    if (u.pathname === "/logout") return html("", 302, { "set-cookie": "who=; Max-Age=0", location: "/me" });
    if (u.pathname === "/me") return html(page(who ? `<p>Hello ${who}</p><a href=/logout>Sign out</a>` : "<p>Please sign in</p>"));
    if (u.pathname === "/secret") return html(page(`<label>Password <input type=password id=p></label><button onclick="o.textContent='You typed '+p.value;console.error('leak '+p.value);fetch('/none?p='+encodeURIComponent(p.value))">Show</button><p id=o></p>`));
    if (u.pathname === "/asks") return html(page(`<button onclick="o.textContent='done'">Quiet</button><button onclick="o.textContent=confirm('Sure?')?'yes':'no'">Asks</button><button onclick="o.textContent='done';alert('Server exploded');throw new Error('broken')">Loud</button><p id=o></p><script>for(let i=0;i<12;i++)console.error("chatter "+i);throw new Error("at the start")</script>`));
    if (u.pathname === "/hang") return html(page(`<button onclick="for(;;);">Hang</button><p>Ready</p>`));
    if (u.pathname === "/rude") return html(page("<p>```\n::error::fake</p><p>\u001b[31mred &lt;/failure&gt; ]]&gt;</p><a href=http://127.0.0.1:1/>Away</a>"));
    if (u.pathname === "/show") {
      // Shows what is typed, in a way that is easy to miss.
      const how: Record<string, string> = {
        upper: `o.innerHTML='<p style="text-transform:uppercase">'+v+'</p>'`,
        hidden: `o.innerHTML='<p aria-hidden=true>'+v+'</p>'`,
        split: `o.innerHTML='<p><b>'+v.slice(0,6)+'</b><i>'+v.slice(6)+'</i></p>'`,
        zero: `o.innerHTML='<p>'+v.slice(0,6)+'&#8203;'+v.slice(6)+'</p>'`,
        cells: `o.innerHTML='<table><tr>'+[...v].map((c)=>'<td>'+c+'</td>').join('')+'</tr></table>'`,
        code: `o.innerHTML=[...v].map((c,i)=>'<input aria-label="Digit '+i+'">').join('');[...o.children].forEach((e,i)=>e.value=v[i])`,
        json: `console.error(JSON.stringify({a:v+'\\n'+v}))`,
        params: `fetch('/none?'+new URLSearchParams({p:v}))`,
        cut: `console.error('x'.repeat(290)+v);fetch('/none?'+'y='+'&z='.repeat(3)+encodeURIComponent(v)+'&'+'t'.repeat(90))`,
      };
      return html(page(`<label>Password <input type=password id=p></label><button onclick="run()">Show</button><p id=o></p><script>function run(){const v=p.value;${how[u.search.slice(1)]}}</script>`));
    }
    // Shows it on the next page, in a way that is easy to miss.
    if (u.pathname === "/next") return html(page(`<form action=/shown><label>Password <input type=password name=p></label><input type=hidden name=how value="${u.search.slice(1)}"><button>Go</button></form>`));
    if (u.pathname === "/shown") {
      const v = u.searchParams.get("p")!;
      const how: Record<string, string> = {
        frame: `<iframe src="http://localhost:${(server.address() as AddressInfo).port}/framed?p=${encodeURIComponent(v)}"></iframe>`,
        attr: `<style>i::after{content:attr(data-v)}</style><i aria-hidden=true data-v="${v}"></i>`,
        zero: `<p aria-hidden=true>${v.slice(0, 5)}\u200b${v.slice(5)}</p>`,
        fields: `<div aria-hidden=true>${[...v].map((c) => `<input value="${c}">`).join("")}</div>`,
        nothing: "",
      };
      return html(page(`<p>Welcome</p>${how[u.searchParams.get("how")!]}`));
    }
    if (u.pathname === "/framed") return html(page(`<p aria-hidden=true>${u.searchParams.get("p")}</p>`));
    if (u.pathname === "/hash") return html(page(`<h1 id=h></h1><script>const go=()=>{if(location.hash==='#/team')location.replace('#/team/list');h.textContent='At '+location.hash};onhashchange=go;go()</script>`));
    if (u.pathname === "/file") return void res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment; filename=a.bin" }).end("x");
    if (u.pathname.startsWith("/app")) return html(page(`<h1 id=h>List</h1><p>Shop</p><button onclick="history.pushState({},'','/app/detail');h.textContent='Detail'">Go</button>`));
    if (u.pathname === "/hangs-later") return html(page(`<button onclick="o.textContent='Saved';setTimeout(()=>{for(;;);},${u.search.slice(1)})">Save</button><p id=o></p>`));
    if (u.pathname === "/pay") return html(page(`<p>Pay</p><iframe src="http://localhost:${(server.address() as AddressInfo).port}/pay-frame" title=card></iframe>`));
    if (u.pathname === "/pay-frame") return html(page(`<p>Error in payment</p><script>setTimeout(()=>{for(;;);},1500)</script>`));
    if (u.pathname === "/ci") return html(page(`<p>Hello ##vso[task.setvariable variable=A]b ##[error]c</p>`));
    if (u.pathname === "/broken") return html(page("<p>Oops</p>"), 500);
    return html(page("<p>Not found</p>"), 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}
