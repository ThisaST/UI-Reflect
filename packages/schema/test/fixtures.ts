import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { UITree } from "../src/types.js";

/** Absolute path to the committed page fixtures. */
export const PAGES_DIR = join(import.meta.dirname, "../fixtures/pages");
/** Path to the committed token regression baseline. */
export const BASELINE_PATH = join(import.meta.dirname, "../fixtures/token-baseline.json");

export interface Fixture {
  name: string;
  tree: UITree;
}

/** Load every page fixture, sorted by name for deterministic ordering. */
export function loadFixtures(): Fixture[] {
  return readdirSync(PAGES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({
      name: f.replace(/\.json$/, ""),
      tree: JSON.parse(readFileSync(join(PAGES_DIR, f), "utf8")) as UITree,
    }));
}
