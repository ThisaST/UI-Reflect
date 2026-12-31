/**
 * @ui-reflect/reflect-web — the transport-agnostic CDP reflector core.
 *
 * This entry point has NO Node-only imports, so it also runs in a Chrome
 * extension. The Node CDP transport + live page reflection live in the separate
 * `@ui-reflect/reflect-web/node` entry (see src/node/).
 *
 * See docs/web-reflector.md for the pipeline and edge cases.
 */

export type {
  CDPTransport,
  AXNode,
  AXValue,
  AXProperty,
  AXTreeResult,
  PxBox,
  Viewport,
} from "./transport.js";
export { boolProp, prop, roleOf, nameOf, valueOf } from "./transport.js";

export { normalizeBox, isOffViewport, isZeroArea } from "./normalize.js";
export { affordancesFor } from "./affordances.js";

export type { ReflectOptions, ReflectResult, TextPiece } from "./reflect.js";
export { reflectAXTree } from "./reflect.js";
export { StableIds } from "./stable-ids.js";

export { ElementResolver } from "./resolve.js";
