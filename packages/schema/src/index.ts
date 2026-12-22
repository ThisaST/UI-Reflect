/**
 * @ui-reflect/schema — canonical node schema, compact serializer, structural
 * pruner, snapshot diffing, token metering, and A2UI export for the UI-Reflect
 * compact IR.
 *
 * See `docs/schema-spec.md` for the authoritative specification.
 */

export type {
  Role,
  RoleCode,
  Aff,
  Src,
  BBox,
  UIState,
  UINode,
  UITree,
  UIDiff,
  UINodeDelta,
  Trust,
  UIEnvelope,
} from "./types.js";

export {
  ROLE_TO_CODE,
  CODE_TO_ROLE,
  toRoleCode,
  fromRoleCode,
  isRoleCode,
} from "./roles.js";

export {
  NAME_MAX,
  VAL_MAX,
  truncate,
  normalizeState,
  toWire,
  serialize,
  serializeNodes,
  parse,
  prettyPrint,
} from "./serialize.js";

export {
  DEDUP_THRESHOLD,
  DEDUP_KEEP,
  AFF_ORDER,
  prune,
  sentinelParent,
} from "./prune.js";
export type { PruneOptions } from "./prune.js";

export {
  serializeText,
  serializeNode,
  textLineIds,
  impliedAff,
  isActionable,
  isTextNode,
  DEFAULT_TEXT_BUDGET,
  measureTextTokens,
} from "./serialize-text.js";
export type { SerializeTextOptions, TextMode } from "./serialize-text.js";

export { computeDiff, applyDiff } from "./diff.js";

export type { Encoding } from "./tokens.js";
export {
  measureTokens,
  measureTree,
  tokensPerNode,
  measureBoth,
} from "./tokens.js";

export type { A2UINode, A2UIDocument } from "./a2ui.js";
export { isAuthored, toA2UI } from "./a2ui.js";
