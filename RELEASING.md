# Releasing UI-Reflect

Three packages are published to npm; `@ui-reflect/bench` is private and never is.

| Package | What users get |
|---|---|
| `@ui-reflect/schema` | IR types, serializers, diff, token metering, A2UI export |
| `@ui-reflect/reflect-web` | CDP reflector (`/node` entry for the raw-CDP transport) |
| `@ui-reflect/mcp-server` | the `ui-reflect-mcp` bin (`npx -y @ui-reflect/mcp-server`) |

All three share one version and are released together.

## Before the first release (one-time, needs the npm account owner)

npm no longer accepts tokens for this: classic tokens are gone, and
[publishing directly with a granular token ends in January 2027](https://docs.npmjs.com/about-access-tokens).
Releases use [trusted publishing](https://docs.npmjs.com/trusted-publishers)
instead: npm trusts `release.yml` in this repository, so no secret is stored
and provenance is added by itself. It is set in a package's own settings, so
each package has to be on npm first.

1. Create the `@ui-reflect` organization on npm (nothing was published under
   it on 2026-12-24), or rename the packages to a scope you own.
2. Publish the first version by hand, from a clean checkout of `main`. npm asks
   for your second factor. This version has no provenance; later ones do.
   ```bash
   npm login
   pnpm install --frozen-lockfile && pnpm build
   scripts/pack.sh packs && scripts/publish.sh packs
   ```
3. On npmjs.com, in the settings of **each** of the three packages, add a trusted
   publisher: GitHub Actions, `ThisaST/UI-Reflect`, workflow `release.yml`,
   environment `npm`. npm drops a new entry that has not been used within 2 days,
   so do this just before the next release.
4. In the GitHub repository, create an environment named `npm`. Add yourself as a
   required reviewer to approve each publish by hand.
5. After the first release from a tag has worked, set each package to "Require
   two-factor authentication and disallow tokens".

## Each release

1. Bump `version` in `packages/schema`, `packages/reflect-web` and
   `packages/mcp-server` to the same value. The MCP server reports this version
   in its `serverInfo`.
2. Rehearse it. In GitHub: Actions → Release → Run workflow; without a tag it
   never publishes. Or locally:
   ```bash
   pnpm install --frozen-lockfile
   pnpm build && pnpm typecheck && pnpm test
   scripts/pack.sh packs                  # the exact files npm will receive
   scripts/publish.sh packs --dry-run     # what npm would do with them
   node scripts/packed-smoke.mjs packs    # install them elsewhere, start the server
   ```
3. Commit, tag `v<version>` and push the tag.
   [`release.yml`](.github/workflows/release.yml) checks that the tag matches the
   packages, runs the tests, packs, and publishes those same tarballs.
4. If it broke off half way, run the failed job again: versions that are already
   on npm are skipped.

CI does the packing, the dry run and the install test on every pull request.

## Gate before announcing

The development plan's Phase 5 publicity (blog post, HN, MCP and agent-framework
Discords) waits on the Phase 4 go/no-go gate holding at headline scale. Publish
the numbers either way: see `packages/bench/report/` and the README's caveats.
