/**
 * Token metering. The token budget IS the product, so this must use a real
 * tokenizer, never a character-count proxy.
 *
 * We report both `cl100k_base` (GPT-4 / GPT-3.5, Claude-ish proxy) and
 * `o200k_base` (GPT-4o / o-series) because different benchmark models tokenize
 * differently and we publish both.
 */

import { getEncoding, type Tiktoken } from "js-tiktoken";
import { serialize } from "./serialize.js";
import type { UITree } from "./types.js";

export type Encoding = "cl100k_base" | "o200k_base";

const cache = new Map<Encoding, Tiktoken>();

function enc(encoding: Encoding): Tiktoken {
  let e = cache.get(encoding);
  if (!e) {
    e = getEncoding(encoding);
    cache.set(encoding, e);
  }
  return e;
}

/** Count tokens in an arbitrary string with the given encoding. */
export function measureTokens(str: string, encoding: Encoding = "o200k_base"): number {
  return enc(encoding).encode(str).length;
}

/** Count tokens in a serialized tree. */
export function measureTree(tree: UITree, encoding: Encoding = "o200k_base"): number {
  return measureTokens(serialize(tree), encoding);
}

/**
 * Average tokens per node for a tree — the headline schema metric. The Phase 1
 * gate is ≤25 tokens/node averaged across 10 diverse real pages.
 */
export function tokensPerNode(tree: UITree, encoding: Encoding = "o200k_base"): number {
  if (tree.nodes.length === 0) return 0;
  return measureTree(tree, encoding) / tree.nodes.length;
}

/** Both encodings at once, for the serialization-only comparison table. */
export function measureBoth(str: string): { cl100k: number; o200k: number } {
  return {
    cl100k: measureTokens(str, "cl100k_base"),
    o200k: measureTokens(str, "o200k_base"),
  };
}
