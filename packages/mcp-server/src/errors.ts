/**
 * Everything an agent can be told went wrong.
 *
 * Error text is trusted context, so none of these may carry page content: only
 * ids the agent already holds, our own words, and numbers.
 */
export class ActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionError";
  }
}

export class UnknownElementError extends ActionError {
  constructor(public readonly id: string) {
    super(`element id not present in the current snapshot: ${id}`);
    this.name = "UnknownElementError";
  }
}

/** A native dropdown could not be set to the requested option. */
export class OptionError extends ActionError {
  constructor(id: string, reason: "no-match" | "disabled") {
    // No page content: the option labels are in the snapshot the agent holds.
    super(
      reason === "disabled"
        ? `${id}: that dropdown or option is disabled; nothing was changed`
        : `${id}: no option with that label or value; nothing was changed. The options are listed under the dropdown in the snapshot`,
    );
    this.name = "OptionError";
  }
}

/** The page or the browser stopped answering. */
export class UnresponsiveError extends ActionError {
  constructor(method: string, ms: number, inFrame = false) {
    super(
      method === "Page.navigate"
        ? `the server did not answer within ${ms / 1000} s; the open page is unchanged`
        : inFrame
          ? `a frame in the page has not answered for ${ms / 1000} s (${method}) and is left out from now on; the page itself can still be used. What you did just before may still have taken effect`
          : `the page has not answered for ${ms / 1000} s (${method}); it is very busy, or its own script is stuck in a loop. ` +
            "What you did just before may still have taken effect. Look again: a page that stays stuck is opened anew",
    );
    this.name = "UnresponsiveError";
  }
}

/** A url this server will not open. */
export class BlockedUrlError extends ActionError {
  constructor(kind: "file" | "other") {
    super(
      kind === "file"
        ? "file: urls are not opened, because a page could then lead an agent to read files on this computer. Serve the folder over http, or start the server with UIR_ALLOW_FILE=1"
        : "only http:, https:, data: and about:blank urls can be opened",
    );
    this.name = "BlockedUrlError";
  }
}
