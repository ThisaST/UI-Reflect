import { launchBrowser, ReflectSession } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";

const browser = await launchBrowser();
const { transport, close } = await connectCDP({ port: browser.port });
const session = new ReflectSession(transport);

const page = await session.snapshot({ url: "https://reflector.thisara.me/demo.html" });
console.log(page.ir);

const result = await session.steps([
  { do: "type", on: 'inp "Email"', text: "ada@example.com" },
  { do: "click", on: 'btn "Add"', expect: ['btn "Send invites" [enabled]'] },
]);
console.log(result.ok, result.changes);

await close();
await browser.close();
