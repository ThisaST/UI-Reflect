# Releasing UI-Reflect

Three packages are published to npm; `@ui-reflect/bench` is private and never is.

| Package | What users get |
|---|---|
| `@ui-reflect/schema` | IR types, serializers, diff, token metering, A2UI export |
| `@ui-reflect/reflect-web` | CDP reflector (`/node` entry for the raw-CDP transport) |
| `@ui-reflect/mcp-server` | the `ui-reflect-mcp` bin (`npx -y @ui-reflect/mcp-server`) |

All three share one version and are released together.

## Before the first release (one-time)

1. Create the `@ui-reflect` scope on npm (or rename the packages to a scope you own).
2. Create an npm **automation** token for it and add it as the repository secret
   `NPM_TOKEN`.
3. Create a GitHub environment named `npm` (the release job runs in it), and
   add required reviewers if you want a manual approval before each publish.

## Each release

1. Bump `version` in `packages/schema`, `packages/reflect-web` and
   `packages/mcp-server` to the same value (for example `0.1.0`). The MCP
   server reports this version in its `serverInfo`.
2. Run the same checks CI runs:
   ```bash
   pnpm install --frozen-lockfile
   pnpm build && pnpm typecheck && pnpm test
   ```
3. Optional dry run of what npm will receive:
   ```bash
   pnpm --recursive publish --dry-run --no-git-checks
   ```
   `workspace:*` dependencies are rewritten to the real version on publish.
4. Commit, tag `v<version>` and push the tag. `.github/workflows/release.yml`
   re-runs the checks, verifies the tag matches all three package versions,
   and publishes with npm provenance.

## Gate before announcing

The development plan's Phase 5 publicity (blog post, HN, MCP and agent-framework
Discords) waits on the Phase 4 go/no-go gate holding at headline scale. Publish
the numbers either way: see `packages/bench/report/` and the README's caveats.
