/** Pictures on a dense display: one pixel per CSS pixel, of the right part, and the page none the wiser. */
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, type Live } from "./live.js";

const T = 30_000;
const TAG = `<meta name=viewport content="width=device-width">`;
// A red button far down, and a blue bar that stays at the bottom of the window.
const BODY = `<style>body{margin:0;background:#fff}</style><div style="height:1500px"></div>
  <button style="display:block;margin-left:100px;width:100px;height:40px;border:0;background:#f00" aria-label=Red></button>
  <div style="height:1500px"></div><footer style="position:fixed;left:0;right:0;bottom:0;height:30px;background:#00f"></footer>
  <script>const seen = []; for (const t of ["resize", "scroll"]) addEventListener(t, () => seen.push(t))</script>`;
const RED = "255,0,0", BLUE = "0,0,255", GREEN = "0,255,0", WHITE = "255,255,255";

/** The size of a PNG and the colour at a point of it. */
function decode(base64: string): { w: number; h: number; at(x: number, y: number): string } {
  const png = Buffer.from(base64, "base64");
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  const bpp = png[25] === 6 ? 4 : 3;
  const parts: Buffer[] = [];
  for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i)) if (png.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(png.subarray(i + 8, i + 8 + png.readUInt32BE(i)));
  const raw = inflateSync(Buffer.concat(parts));
  const row = w * bpp;
  const out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (row + 1)]!;
    for (let x = 0; x < row; x++) {
      const a = x < bpp ? 0 : out[y * row + x - bpp]!, b = y ? out[(y - 1) * row + x]! : 0, c = x < bpp || !y ? 0 : out[(y - 1) * row + x - bpp]!;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * row + x] = raw[y * (row + 1) + 1 + x]! + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
    }
  }
  return { w, h, at: (x, y) => [...out.subarray(y * row + x * bpp, y * row + x * bpp + 3)].join() };
}

describe.each([1, 1.5, 2])("on a display with %s pixels per CSS pixel", (density) => {
  let l: Live;
  beforeAll(async () => {
    const before = process.env.UIR_CHROME_ARGS;
    process.env.UIR_CHROME_ARGS = `${before ?? ""} --force-device-scale-factor=${density}`.trim();
    try {
      l = await live();
      await l.open(TAG + BODY);
    } finally {
      if (before === undefined) delete process.env.UIR_CHROME_ARGS;
      else process.env.UIR_CHROME_ARGS = before;
    }
  }, 40_000);
  afterAll(() => l?.stop());

  const page = async <R>(expression: string): Promise<R> => {
    const t = (await l.browser.acquire()).list()[0]!.transport;
    return (await t.send<{ result: { value: R } }>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  };
  const picture = async (id?: string) => decode(await l.session.screenshot(id));
  const settle = `new Promise((r) => setTimeout(r, 200))`;

  it("the window is as large as the page says, where it was scrolled to, and hears nothing of it", async () => {
    await l.open(TAG + BODY);
    await l.session.resize(1000, 700, undefined);
    expect(await page("devicePixelRatio")).toBe(density);
    await page(`scrollTo(0, 1200); ${settle}.then(() => { seen.length = 0 })`);
    const p = await picture();
    expect([p.w, p.h]).toEqual([1000, 700]);
    // The button is at 1500 of the page, so at 300 of the window.
    expect([p.at(150, 320), p.at(150, 290), p.at(150, 350), p.at(500, 690), p.at(500, 660)]).toEqual([RED, WHITE, WHITE, BLUE, WHITE]);
    expect(await page(`${settle}.then(() => [seen.length, scrollY, devicePixelRatio])`)).toEqual([0, 1200, density]);
  }, T);

  it("a scrollbar that takes room is in the picture", async () => {
    // Linux and Windows have these; a style makes them on a Mac too.
    await l.open(TAG + `<style>::-webkit-scrollbar{width:15px;height:15px;background:#0f0}</style>` + BODY);
    await l.session.resize(1000, 700, undefined);
    expect(await page("[innerWidth, Math.round(visualViewport.width)]")).toEqual([1000, 985]);
    const p = await picture();
    expect([p.w, p.h]).toEqual([1000, 700]);
    expect([p.at(992, 690), p.at(980, 690), p.at(980, 600)]).toEqual([GREEN, BLUE, WHITE]);
  }, T);

  it("one element is as large as the page says, with a little around it", async () => {
    const ir = await l.open(TAG + BODY);
    const p = await picture(/"Red".* #([a-z]+\d+)/.exec(ir)![1]!);
    expect([p.w, p.h]).toEqual([116, 56]);
    expect([p.at(58, 28), p.at(10, 10), p.at(105, 45), p.at(3, 28), p.at(58, 52)]).toEqual([RED, RED, RED, WHITE, WHITE]);
  }, T);

  it("a page too wide for a phone is as small as the phone shows it, and its elements are not", async () => {
    await l.open(TAG + BODY);
    await l.session.resize(390, 700, undefined);
    const ir = await l.open(BODY); // no viewport tag: laid out 980 wide
    expect(await page("innerWidth")).toBe(980);
    const p = await picture();
    expect([p.w, p.h]).toEqual([390, 700]);
    expect([p.at(200, 695), p.at(200, 600)]).toEqual([BLUE, WHITE]);
    const e = await picture(/"Red".* #([a-z]+\d+)/.exec(ir)![1]!);
    expect([e.w, e.h, e.at(58, 28)]).toEqual([116, 56, RED]);
  }, T);
});
