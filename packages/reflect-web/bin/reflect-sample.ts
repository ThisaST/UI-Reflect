/**
 * reflect:sample — reflect a live page and print the compact IR plus token
 * counts, next to the raw AXTree baseline for context.
 *
 * Prereq: a Chrome/Chromium running with remote debugging, e.g.
 *   chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir-profile
 *
 * Usage:
 *   pnpm --filter @ui-reflect/reflect-web reflect:sample <url> [--spatial] [--port 9222]
 *   pnpm --filter @ui-reflect/reflect-web reflect:sample            # current tab
 */

import { serialize, measureTokens } from "@ui-reflect/schema";
// Imports the BUILT output — run `pnpm build` first (the reflect:sample script does).
import { connectCDP, reflectPage } from "../dist/node/index.js";

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const url = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : undefined;
  const spatial = process.argv.includes("--spatial");
  const port = Number(arg("--port") ?? 9222);

  const { transport, close } = await connectCDP({ port });
  try {
    const { tree, rawAX } = await reflectPage(transport, { url, spatial, settleMs: 800 });
    const ir = serialize(tree);
    const rawJson = JSON.stringify(rawAX);

    const irCl = measureTokens(ir, "cl100k_base");
    const irO = measureTokens(ir, "o200k_base");
    const rawCl = measureTokens(rawJson, "cl100k_base");
    const nodes = tree.nodes.length;

    console.log("─".repeat(60));
    console.log(`URL:            ${url ?? "(current tab)"}  spatial=${spatial}`);
    console.log(`IR nodes:       ${nodes}`);
    console.log(`IR tokens:      cl100k=${irCl}  o200k=${irO}  (${(irO / nodes).toFixed(1)}/node)`);
    console.log(`raw AXTree:     cl100k=${rawCl}  (${(rawCl / Math.max(1, irCl)).toFixed(1)}× heavier)`);
    console.log("─".repeat(60));
    console.log(ir);
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error("reflect:sample failed:", err?.message ?? err);
  console.error("Is Chrome running with --remote-debugging-port? See bin/reflect-sample.ts header.");
  process.exit(1);
});
