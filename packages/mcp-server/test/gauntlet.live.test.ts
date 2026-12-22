import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionError } from "../src/errors.js";
import { CASES } from "./fixtures/interaction-cases.js";
import { live, type Live } from "./live.js";

const files = mkdtempSync(join(tmpdir(), "uir-up-"));
writeFileSync(join(files, "upload.txt"), "hello");

let l: Live;
beforeAll(async () => void (l = await live({ uploadDir: files })), 40_000);
afterAll(() => l?.stop());

describe("interaction gauntlet (real browser)", () => {
  for (const c of CASES) {
    it(`${c.group}: ${c.title}`, async () => {
      await l.session.snapshot({ url: l.site.url(c.id) });
      const run = async () => {
        for (const s of c.steps) {
          const find = async (on: string) => {
            for (let i = 0; i < 5; i++) {
              const line = (await l.session.snapshot()).ir.split("\n").find((x) => x.includes(`"${on}"`) && / #\w+$/.test(x));
              if (line) return / #(\w+)$/.exec(line)![1]!;
              await new Promise((r) => setTimeout(r, 100));
            }
            throw new Error(`${on} is not in the snapshot`);
          };
          if (s.op === "back") await l.session.go("back");
          else if (s.op === "key") await l.session.perform({ action: "key", text: s.key });
          else
            await l.session.perform({
              id: await find(s.on),
              action: s.op === "select" ? "type" : s.op,
              text: "text" in s ? s.text : undefined,
              to: s.op === "drag" ? await find(s.to) : undefined,
              files: s.op === "upload" ? ["upload.txt"] : undefined,
            });
        }
      };
      if (c.refuse) {
        await expect(run()).rejects.toBeInstanceOf(ActionError);
        expect(l.site.records(c.id)).toEqual([]);
      } else {
        await run();
        await expect.poll(() => l.site.records(c.id).at(-1), { timeout: 1500 }).toBe(c.want);
      }
    }, 20_000);
  }
});
