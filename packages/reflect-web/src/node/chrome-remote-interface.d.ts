// chrome-remote-interface ships no bundled types. We only touch it through the
// dynamic import in cdp-transport.ts and immediately cast to a minimal shape, so
// an opaque module declaration is sufficient (and keeps the core build clean).
declare module "chrome-remote-interface";
