/**
 * @ui-reflect/mcp-server — programmatic entry.
 *
 * `buildServer` + `ReflectSession` are exported so the server can be embedded or
 * tested with an injected transport. The stdio binary lives in `bin/`.
 */

export { buildServer, type ServerOptions } from "./server.js";
export {
  ReflectSession,
  STEP_ACTIONS,
  checkStep,
  OptionError,
  UnknownElementError,
  type SnapshotArgs,
  type SnapshotEnvelope,
  type DiffEnvelope,
  type DescribeEnvelope,
  type Action,
  type ActArgs,
  type ActEnvelope,
  type CheckArgs,
  type BrowserSource,
  type Effect,
  type SessionOptions,
  type Step,
  type StepsEnvelope,
} from "./session.js";
export { ActionError, BlockedUrlError, UnresponsiveError } from "./errors.js";
export { checkDownloadDir, Downloads, type Download } from "./downloads.js";
export { login, type LoginOptions } from "./login.js";
export { ManagedBrowser, type ManagedOptions } from "./managed-browser.js";
export { SnapshotStore, DEFAULT_KEEP } from "./snapshot-store.js";
export type { ResetReason } from "./snapshot-store.js";
export { parsePattern, type Pattern } from "./match.js";
export { copyProfile } from "./profile.js";
export { launchBrowser, removeFoldersNow, sweepStaleProfiles, type LaunchedBrowser, type LaunchOptions } from "./launch-browser.js";
