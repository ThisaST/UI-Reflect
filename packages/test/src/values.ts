/**
 * `${NAME}`, `${env.NAME}` and `${secret.NAME}` in test files, and keeping the
 * secret ones out of everything that is printed or written.
 */

/** Something is wrong with what a test file asks for; the message is for its author. */
export class ValueError extends Error {}

/** An environment variable called like this is hidden even when it is read as `env.` */
const SOUNDS_SECRET = /PASSW|PASSPHRASE|API_?KEY|SECRET|TOKEN|PRIVATE|CREDENTIAL|_PWD|(^|_)(PASS|KEY|AUTH|CREDS?)(_|$)/i;
/** Fewer characters than this before a "…" may be anything. */
const TELLING = 4;
const SHOWN = 300;

/**
 * Between two characters: invisible ones that sites put in to break long words,
 * and the new line or the next cell that a snapshot starts where a page breaks a
 * text over elements. One way to read each, or a page of blank lines takes ages: U+FEFF
 * is an invisible character and white space.
 */
const LINE_END = '"?(?: \\[[^[\\]\\n]*\\])?(?: #[a-z]+\\d+)?';
const LINE_START = '(?:- )*(?:[A-Za-z]+ ")?';
const BREAK = `\\p{Cf}*(?: \\| |${LINE_END}(?:[^\\S\\n\\uFEFF][^\\S\\n]*)?\\n\\s*${LINE_START})?`;
/**
 * The backslashes before a character that was escaped, maybe more than once. Only from the
 * first of them on, or with an end: a text of nothing but backslashes is else tried from
 * each one to the last, which takes minutes.
 */
const ESCAPES = "(?<!\\\\)\\\\+", SOME_ESCAPES = "\\\\{1,32}";
/** White space in a secret is any on the page, and as JSON, addresses and forms write it. */
const SPACE = `(?:(?:${LINE_END}(?=\\s))?(?:[\\s\\p{Cf}]|(?:${ESCAPES}|(?<=\\\\)${SOME_ESCAPES})[nrt]|\\+|%(?:25)*(?:20|0[ad]))+${LINE_START})`;

export class Secrets {
  private readonly known = new Map<string, string>();
  private pattern: { re: RegExp; of: [value: string, name: string][] } | undefined;

  add(name: string, value: string): void {
    this.known.set(value, `\${${name}}`);
    this.pattern = undefined;
  }

  get values(): string[] {
    return [...this.known.keys()];
  }

  /**
   * The text with every secret replaced by its name: in any case, encoded as in
   * an address or a form, escaped as in a snapshot, or cut short with a "…".
   */
  mask(text: string): string {
    return this.replace(text, (_, name) => name);
  }

  /** The text with something else in place of each secret that is found in it, in whatever form. */
  replace(text: string, by: (found: string, name: string, value: string) => string): string {
    if (!this.known.size) return text;
    const { re, of } = (this.pattern ??= this.compile());
    return text.replace(re, (found, ...groups: unknown[]) => {
      const [value, name] = of[groups.slice(0, of.length).findIndex((g) => g !== undefined)]!;
      return by(found, name, value);
    });
  }

  /** The place `at`, or if that is within a secret, where this begins and ends: half of one is not known for one. */
  around(text: string, at: number): [from: number, to: number] {
    if (!this.known.size) return [at, at];
    for (const m of text.matchAll((this.pattern ??= this.compile()).re)) {
      if (m.index >= at) break;
      if (m.index + m[0].length > at) return [m.index, m.index + m[0].length];
    }
    return [at, at];
  }

  /** Does a snapshot have one of them spread over fields, as one-time codes are typed? */
  scattered(page: string): boolean {
    const flat = (s: string) => s.replace(/[\s\p{Cf}]+/gu, "").toLowerCase();
    const fields = flat([...this.mask(page).matchAll(/^.*?: (.*?)(?: \[[^[\]\n]*\])*(?: #[a-z]+\d+)?$/gm)].map((m) => m[1]).join(""));
    return this.values.some((v) => flat(v) !== "" && fields.includes(flat(v)));
  }

  /** The same for every text in a value. */
  maskAll<T>(value: T): T {
    if (typeof value === "string") return this.mask(value) as T;
    if (Array.isArray(value)) return value.map((v) => this.maskAll(v)) as T;
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.maskAll(v)])) as T;
    return value;
  }

  /** One expression for all of them, so that no name put in for one is taken for another. */
  private compile(): NonNullable<Secrets["pattern"]> {
    // The longest first: one may be part of another.
    const all = [...this.known].sort((a, b) => b[0].length - a[0].length);
    const parts: string[] = [];
    const of: [string, string][] = [];
    for (const cut of [false, true]) {
      for (const [value, name] of all) {
        const chars = [...value.trim().replace(/\s*\n\s*/g, "\n").replace(/[^\S\n]+/g, " ")].map((c, i, all) => anyForm(c, all[all[i - 1] === "\n" ? i - 2 : i - 1] === "\\"));
        const apart = chars.slice(0, SHOWN).reduce((all, c, i) => all + (i && !c.startsWith(SPACE) && !chars[i - 1]!.startsWith(SPACE) ? BREAK : "") + c, "");
        if (!chars.length || (cut && chars.length <= TELLING)) continue;
        // Nothing on a page is shown longer than this, and a key can be very long.
        if (!cut) parts.push(`(${apart}${chars.slice(SHOWN).join("")})`);
        // As much of it as is there, up to a "…" that may have cut an encoded character in two.
        else parts.push(`(${chars.slice(0, TELLING).join("")}${chars.slice(TELLING, SHOWN).slice(0, chars.length - TELLING - 1).reduceRight((rest, c) => `(?:${c}${rest})?`, "")}(?:%[0-9a-f]?|\\\\)?(?=…))`);
        of.push([value, name]);
      }
    }
    return { re: new RegExp(parts.join("|"), "giu"), of };
  }
}

/**
 * A character as itself, or as addresses, forms and quoted texts write it. After a backslash,
 * also one before a line break that may be dropped, its own cannot be told from that one's.
 */
function anyForm(c: string, afterBackslash: boolean): string {
  if (c === " ") return SPACE;
  if (c === "\n") return `${SPACE}?`; // a field of one line drops it
  const plain = c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  const coded = [...Buffer.from(c)].map((b) => `%(?:25)*${b.toString(16).padStart(2, "0")}`).join("");
  const code = c.codePointAt(0)!;
  const inJson = code < 0x10000 ? `|${afterBackslash ? SOME_ESCAPES : ESCAPES}u${code.toString(16).padStart(4, "0")}` : "";
  const name = { "&": "amp|", "<": "lt|", ">": "gt|", '"': "quot|", "'": "apos|" }[c];
  const inHtml = name ? `|&(?:${name}#0*${code}|#x0*${code.toString(16)});` : "";
  // JSON in a console message in a snapshot: escaped more than once.
  return `(?:${c === '"' || c === "\\" ? `(?:${afterBackslash && c === '"' ? SOME_ESCAPES : ESCAPES})?` : ""}${plain}|${coded}${inJson}${inHtml})`;
}

export interface Sources {
  vars: Record<string, string>;
  env: Record<string, string | undefined>;
  secrets: Secrets;
}

const REFERENCE = /\$\$\{|\$\{([^}]*)\}?/g;

/**
 * Fill in the references of one text. In an element description a value that
 * lands between quotes stays between them, whatever is in it. In a check none may
 * be empty.
 */
export function fill(text: string, from: Sources, as: "text" | "check" | "pattern" = "text"): string {
  return text.replace(REFERENCE, (whole, ref: string | undefined, at: number) => {
    if (ref === undefined) return "${"; // written as $${
    if (!whole.endsWith("}")) throw new ValueError("a ${ without its }; write $${ if the text really has ${ in it");
    const value = look(ref.trim(), from);
    if (as !== "text" && !value.trim()) throw new ValueError(`${whole} is empty, so this would fit anything`);
    return as === "pattern" && inQuotes(text, at) ? value.replace(/(["\\])/g, "\\$1") : value;
  });
}

function look(ref: string, { vars, env, secrets }: Sources): string {
  const m = /^(?:(env|secret)\.)?([A-Za-z_]\w*)(?::-(.*))?$/s.exec(ref);
  if (!m) throw new ValueError(`\${${ref}} is not a reference; use \${NAME}, \${env.NAME}, \${env.NAME:-default} or \${secret.NAME}, or write $\${ for the text itself`);
  const [, kind, name, fallback] = m as unknown as [string, string | undefined, string, string | undefined];
  if (fallback !== undefined && kind !== "env") throw new ValueError(`only \${env.NAME:-default} can have a default, not \${${kind ? `${kind}.` : ""}${name}}`);
  if (!kind) {
    if (!Object.hasOwn(vars, name)) throw new ValueError(`\${${name}} is not under vars; an environment variable is \${env.${name}}`);
    return vars[name]!;
  }
  // Set but empty is how a CI passes on a secret it does not have.
  const value = env[name] || fallback;
  if (value === undefined) throw new ValueError(`the environment variable ${name} is not set`);
  if (env[name] && (kind === "secret" || SOUNDS_SECRET.test(name))) secrets.add(`${kind}.${name}`, value);
  return value;
}

function inQuotes(text: string, at: number): boolean {
  let quoted = false;
  for (let i = 0; i < at; i++) {
    if (text[i] === "\\" && quoted) i++;
    else if (text[i] === '"') quoted = !quoted;
  }
  return quoted;
}
