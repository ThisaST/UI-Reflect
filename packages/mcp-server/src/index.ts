/**
 * @ui-reflect/mcp-server — programmatic entry.
 *
 * `buildServer` + `ReflectSession` are exported so the server can be embedded or
 * tested with an injected transport. The stdio binary lives in `bin/`.
 */

export { buildServer } from "./server.js";
export {
  ReflectSession,
  OptionError,
  UnknownElementError,
  type SnapshotArgs,
  type SnapshotEnvelope,
  type DiffEnvelope,
  type DescribeEnvelope,
  type Action,
} from "./session.js";
export { SnapshotStore, DEFAULT_KEEP } from "./snapshot-store.js";
export type { ResetReason } from "./snapshot-store.js";
export { launchBrowser, sweepStaleProfiles, type LaunchedBrowser } from "./launch-browser.js";
