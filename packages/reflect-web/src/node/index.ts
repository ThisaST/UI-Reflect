/**
 * @ui-reflect/reflect-web/node — Node-only entry: live CDP transport + page
 * reflection. Keep all Node-only imports (chrome-remote-interface) behind this
 * entry so the core (`@ui-reflect/reflect-web`) stays transport-agnostic.
 */

export { connectCDP } from "./cdp-transport.js";
export type { ConnectOptions, CDPConnection } from "./cdp-transport.js";
export { NavigationAbortedError, reflectPage } from "./reflect-page.js";
export type { ReflectPageOptions, ReflectPageResult } from "./reflect-page.js";
export { clickablesIn, findClickables, unseenIn, type DomSnapshot } from "./clickables.js";
export { FrameTracker } from "./frames.js";
export type { FrameRef } from "./frames.js";
export { BrowserTabs, BrowserTimeoutError } from "./tabs.js";
export type { Tab, TabInfo } from "./tabs.js";
