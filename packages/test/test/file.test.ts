import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it } from "vitest";
import { FileError, loadTests } from "../src/file.js";
import { ignores } from "../src/run.js";
import { fill, Secrets } from "../src/values.js";
import { computing } from "./computing.js";

const dir = mkdtempSync(join(tmpdir(), "uir-files-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const load = (text: string, env = {}, secrets = new Secrets()) => {
  const file = join(dir, `t${++n}.ui.yaml`);
  writeFileSync(file, text);
  return loadTests(file, env, secrets);
};
const problems = (text: string, env = {}) => {
  try {
    load(text, env);
  } catch (e) {
    if (e instanceof FileError) return e.problems.map((p) => p.replace(/^.*\.ui\.yaml/, "")).join("\n");
    throw e;
  }
  return "none";
};
const STEP = `tests:\n  - name: a\n    url: http://x/\n    steps:\n`;

describe("a test file", () => {
  it("becomes tests that are ready to run", () => {
    const [a, b] = load(`
url: http://localhost:3000/app/
vars: { WHO: Ada }
setup:
  - { do: click, on: btn "Start" }
tests:
  - name: first
    steps:
      - do: type
        on: inp "Name"
        text: \${WHO} 01234
        expect: Hello
  - name: second
    url: team
    size: 390x844
    check: { mobile: true, ignore: "low contrast*" }
`);
    expect(a).toMatchObject({ url: "http://localhost:3000/app/", line: 7, steps: [{ do: "type", text: "Ada 01234", expect: ["Hello"] }], waitMs: 5000 });
    expect(a!.shown).toEqual({ setup: ['click btn "Start"'], steps: ['type inp "Name" "${WHO} 01234"; expect Hello'] });
    // Setup belongs to the page of the file, so the test's own page is opened after it.
    expect(b).toMatchObject({ url: "http://localhost:3000/app/", then: "http://localhost:3000/app/team", steps: [], size: { width: 390, height: 844 }, check: { args: { mobile: true }, ignore: ["low contrast*"] } });
  });
  it("may be JSON, with true and numbers in it", () => {
    expect(load(`{"tests":[{"name":"a","url":"http://x/","check":{"mobile":true,"widths":[375]}}]}`)[0]!.check!.args).toEqual({ mobile: true, widths: [375] });
  });
  it("keeps every value as it was written", () => {
    const [t] = load(`${STEP}      - { do: type, on: inp "a", text: no, expect: 1.10 }\n      - { do: type, on: inp "a", text: }\n`);
    expect(t!.steps).toEqual([{ do: "type", on: 'inp "a"', text: "no", expect: ["1.10"] }, { do: "type", on: 'inp "a"', text: "" }]);
  });

  it.each([
    ["an unknown setting", `${STEP}      - { click: x }`, /:5: tests\[1\]\.steps\[1\]: unknown setting click/],
    ["a setting of the file in a test", `url: http://x/\ntests:\n  - { name: a, waitMs: 9, check: true }`, /unknown setting waitMs here; it goes at the top/],
    ["a text that YAML takes apart", `${STEP}      - expect: inp "Email": a@b.co`, /:5: .*single quotes/],
    ["the same in a list", `${STEP}      - expect:\n          - inp "Email": a@b.co`, /:6: .*single quotes/],
    ["a star that YAML takes for something else", `${STEP}      - expect: * "Save"`, /:5: .*single quotes/],
    ["a value between brackets, once", `${STEP}      - expect: [hdg "\${env.X}", b]\n      - expect: c\n      - expect: d`, /^:5: .*single quotes$/],
    ["a # that YAML takes for a comment", `${STEP}      - expect: Order #12`, /:5: # starts a comment/],
    ["the same behind an element", `${STEP}      - expect:\n          - hdg "Team" #e12`, /:6: # starts a comment/],
    ["the same in vars", `vars:\n  A: x #y\n${STEP}      - expect: a`, /:2: # starts a comment/],
    ["a ! that YAML takes for a tag", `${STEP}      - expect: !Error Team`, /:5: .*single quotes/],
    ["an & that YAML takes for an anchor", `${STEP}      - expect: &Error Team`, /:5: &Error is an anchor that nothing uses/],
    ["a # after an alias", `vars: { A: &m x }\n${STEP}      - expect: *m #12`, /:6: # starts a comment/],
    ["a text that is only a comment", `${STEP}      - { do: click, on: btn "a", expect: b }\n      - do: type\n        on: inp "a"\n        text: #urgent\n        expect: b`, /# starts a comment/],
    ["an empty url check", `vars: { E: "" }\n${STEP}      - url: "\${E}"`, /:6: .*\$\{E\} is empty/],
    ["an empty default", `${STEP}      - url: "\${env.NOPE:-}"`, /is empty/],
    ["a url check that fits every address", `${STEP}      - url: /`, /part of every address/],
    ["an empty value in what to ignore", `vars: { E: "" }\nurl: http://x/\ntests: [{ name: a, check: { ignore: ["\${E}*"] } }]`, /is empty/],
    ["an empty value in an element", `vars: { E: "" }\n${STEP}      - expect: 'row "\${E}*"'`, /:6: .*\$\{E\} is empty/],
    ["a click on nothing", `${STEP}      - { do: click, expect: a }`, /click needs the element/],
    ["typing nothing", `${STEP}      - { do: type, on: inp "a", expect: a }`, /type needs text/],
    ["a text that would be left unused", `${STEP}      - { do: click, on: btn "a", text: b, expect: a }`, /click does nothing with text/],
    ["a role that does not exist", `${STEP}      - expect: buton "Save"`, /:5: .*unknown role/],
    ["an id", `${STEP}      - expect: "#e12"`, /:5: .*only good for one reading/],
    ["an id copied with its line", `${STEP}      - { do: click, on: 'btn "Go" #e12', expect: x }`, /only good for one reading/],
    ["an action that was left out", `${STEP}      - { on: inp "a", text: hi }`, /no action/],
    ["a test that checks nothing", `${STEP}      - { do: click, on: btn "Go" }`, /:2: tests\[1\]: checks nothing/],
    ["a test without an address", `tests:\n  - { name: a, check: true }`, /:2: tests\[1\]: has no url/],
    ["an address that is none", `tests:\n  - { name: a, url: /x, check: true }`, /not a full address/],
    ["an address of another kind", `tests:\n  - { name: a, url: "file:///etc/passwd", check: true }`, /only http/],
    ["the same name twice", `url: http://x/\ntests:\n  - { name: a, check: true }\n  - { name: a, check: true }`, /:4: .*same name/],
    ["a key given twice", `url: http://x/\nurl: http://y/\ntests: []`, /:2: .*unique/],
    ["no tests", `url: http://x/\ntests: []`, /has no tests/],
    ["an empty file", ``, /settings|missing/],
    ["an empty check", `${STEP}      - expect:`, /is empty/],
    ["a number out of range", `url: http://x/\nwaitMs: 99999\ntests:\n  - { name: a, check: true }`, /:2: waitMs: .*0 to 30000/],
    ["a touch target without a touch screen", `url: http://x/\ntests:\n  - { name: a, check: { touchTarget: 44 } }`, /touch screens/],
    ["an unknown value", `${STEP}      - expect: \${NOPE}`, /not under vars.*env\.NOPE/],
    ["an environment variable that is not set", `url: \${env.BASE}\ntests:\n  - { name: a, check: true }`, /:1: url: the environment variable BASE is not set/],
    ["a secret with a default", `${STEP}      - expect: \${secret.X:-y}`, /only .*env.* can have a default/],
  ])("is refused for %s, with the line", (_, text, want) => expect(problems(text)).toMatch(want));

  it("may have comments where they cannot be mistaken", () => {
    expect(problems(`url: http://x/ # the app\ntests: # two\n  - name: a # first\n    steps:\n      # what it says\n      - expect: 'Order #12' # quoted\n`)).toBe("none");
  });
  it("lists all that is wrong at once", () => {
    expect(problems(`${STEP}      - expect: "#e1"\n      - expect: buton "x"\n`).split("\n")).toHaveLength(2);
  });
});

describe("values", () => {
  it("come from vars, the environment or a default", () => {
    const from = { vars: { A: "1" }, env: { B: "2", EMPTY: "" }, secrets: new Secrets() };
    expect(fill("${A} ${env.B} ${env.C:-http://x:1/} ${env.EMPTY:-d} $${A}", from)).toBe("1 2 http://x:1/ d ${A}");
  });
  it("stay between the quotes of an element", () => {
    const from = { vars: { A: 'a" > btn "b' }, env: {}, secrets: new Secrets() };
    expect(fill('row "${A}"', from, "pattern")).toBe('row "a\\" > btn \\"b"');
    expect(fill('say "${A}"', from)).toBe('say "a" > btn "b"');
  });
  it("are hidden in every form when secret, or called like one", () => {
    const secrets = new Secrets();
    fill("${secret.PW} ${env.API_TOKEN} ${env.ADMIN_PASS} ${env.STRIPEAPIKEY} ${env.HOST}", { vars: {}, env: { PW: 'p "w&1!long', API_TOKEN: "tok123", ADMIN_PASS: "sesame", STRIPEAPIKEY: "sk9live", HOST: "example" }, secrets });
    const pw = "${secret.PW}";
    for (const form of ['p "w&1!long', 'P "W&1!LONG', 'p \\"w&1!long', 'p \\\\\\"w&1!long', "p%20%22w%261!long", "p+%22w%261%21long", "p%20%22w%261%21long", '- txt "p "w"\n    - &1!long']) {
      expect(secrets.mask(`<${form}>`), form).toBe(form.startsWith("- txt") ? `<- txt "${pw}>` : `<${pw}>`);
    }
    for (const cut of ['p "w&1…', "p%20%22w%261%2…", 'p \\"w&1!l…']) expect(secrets.mask(`<${cut} → 404`), cut).toBe(`<${pw}… → 404`);
    expect(secrets.mask("tok123 sesame sk9live example p…")).toBe("${env.API_TOKEN} ${env.ADMIN_PASS} ${env.STRIPEAPIKEY} example p…");
    // Invisible characters, cells, HTML and JSON escapes, encoded twice.
    for (const form of ["t\u200bo\u00adk123", "tok \uFEFF\n123", "tok\uFEFF\uFEFF \uFEFF\n\uFEFF123", "t | o | k | 1 | 2 | 3", "\\u0074ok123", "%2574ok123"]) expect(secrets.mask(`<${form}>`), form).toBe("<${env.API_TOKEN}>");
    expect(secrets.mask("<p &quot;w&amp;1!long>")).toBe(`<${pw}>`);
    fill("${secret.PEM}", { vars: {}, env: { PEM: "-- KEY --\nMIIab\ncdef\n-- END --\n" }, secrets });
    expect(secrets.mask(String.raw`{"key":"-- KEY --\nMIIab\ncdef\n-- END --\n"}`)).toBe('{"key":"${secret.PEM}\\n"}');
    expect(secrets.mask("<-- KEY --MIIabcdef-- END -->")).toBe("<${secret.PEM}>");
    const digits = (code: string) => [...code].map((c, i) => `  inp "Digit ${i}": ${c} #e${i}`).join("\n");
    expect([secrets.scattered(digits("tok123")), secrets.scattered(digits("tok124"))]).toEqual([true, false]);

  });
});

it("hides a very long secret in a very long page in good time", { timeout: 30_000 }, () => {
  const secrets = new Secrets();
  const key = "k9" + "aB3!x".repeat(800);
  secrets.add("secret.KEY", key);
  const page = `${'lnk "Some text" #e1\n'.repeat(20_000)}${key} ${key.slice(0, 150)}…`;
  expect(secrets.mask(page)).toMatch(/\n\$\{secret\.KEY\} \$\{secret\.KEY\}…$/);
  // Only the search is timed. V8 builds the expression once, at its first use, which
  // takes a second or two for a key this long on a slow computer.
  expect(computing(() => secrets.mask(page))).toBeLessThan(1000);

  const spaced = new Secrets();
  spaced.add("secret.ABC", "a b c d");
  const blank = `a${"\n ".repeat(3000)}b${" ".repeat(3000)}c${"\n".repeat(3000)}`;
  expect(computing(() => spaced.mask(blank))).toBeLessThan(1000);
});

it("hides a secret in good time, whatever else a page or a program says", { timeout: 60_000 }, () => {
  for (const secret of ["hunter2", "h b c", "\\\\srv\\h x", '"h"\\n', "h one\nh two"]) {
    const secrets = new Secrets();
    secrets.add("secret.S", secret);
    secrets.mask("warm up");
    for (const part of ["\uFEFF", "\u200b", "h [", "\\", 'h" [a', "h\\", "\\\\srv", "h #a", "%25", "h\n", "h ", " ", "\\n", '"', "a: ["]) {
      for (const first of ["", "h", "\\\\srv"]) {
        const text = `${first}${part.repeat(200_000 / part.length)}`;
        for (const what of ["mask", "scattered"]) {
          const about = JSON.stringify([what, secret, first, part]);
          // Broken off if need be: some of these once took longer than anyone would wait.
          const search = () => runInNewContext("secrets[what](text)", { secrets, text, what }, { timeout: 20_000 });
          expect(computing(() => expect(search, about).not.toThrow()), about).toBeLessThan(1500);
        }
      }
    }
  }
});

it("hides a secret with backslashes and quotes, however often it was escaped", () => {
  for (const secret of ["a\\b", "\\\\srv\\share", 'x"y', '"x\\', "\\é", "a\\\\\\b\nc"]) {
    const secrets = new Secrets();
    secrets.add("secret.S", secret);
    for (const ascii of [false, true]) {
      let form = secret;
      for (let times = 0; times < 5; times++) {
        expect(secrets.mask(`<${form}>`), `${secret} ${times} ${ascii}`).toBe("<${secret.S}>");
        form = JSON.stringify(form).slice(1, -1);
        if (ascii) form = form.replace(/[^ -~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
      }
    }
  }
  const lines = new Secrets();
  lines.add("secret.S", "a\\\né\nb");
  // A field of one line drops the breaks.
  for (const form of ["a\\éb", "a\\\\\\u00e9b", "a\\\\\\\\\\\\u00e9b"]) expect(lines.mask(`<${form}>`), form).toBe("<${secret.S}>");
  const two = new Secrets();
  two.add("secret.S", "one\ntwo");
  for (const times of [1, 64, 500]) expect(two.mask(`<one${"\\".repeat(times)}ntwo>`), String(times)).toBe("<${secret.S}>");
});

it("an ignored problem is known by its text, not its id or screen", () => {
  const line = 'at 360, 390px: low contrast: p.pale "Hard to read" #txt12 (2.1:1, needs 4.5:1)';
  expect(ignores('low contrast: p.pale "Hard to read"*', line)).toBe(true);
  expect(ignores("low contrast*", line)).toBe(true);
  expect(ignores("low contrast", line)).toBe(false);
  expect(ignores("text cut off*", line)).toBe(false);
});
