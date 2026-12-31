# Releasing UI-Reflect

Three packages are published to npm; `@ui-reflect/bench` is private and never is.

| Package | What users get |
|---|---|
| `@ui-reflect/schema` | IR types, serializers, diff, token metering, A2UI export |
| `@ui-reflect/reflect-web` | CDP reflector (`/node` entry for the raw-CDP transport) |
| `@ui-reflect/mcp-server` | the `ui-reflect-mcp` bin (`npx -y @ui-reflect/mcp-server`) |

All three share one version and are released together.

`@ui-reflect/test` is not published yet (`private: true`). Its first version has
to be newer than 0.2.0, and all four packages have to get it together: the
`mcp-server` 0.2.0 on npm lacks what the runner imports, so with that one it stops
at the start. npm also wants the first version of a new package published by hand.

## Let npm trust the workflow (once, needs the npm account owner)

Version 0.1.0 was published by hand on 2026-12-27. Later versions are published
by [`release.yml`](.github/workflows/release.yml) through
[trusted publishing](https://docs.npmjs.com/trusted-publishers): npm trusts that
file in this repository, so no token is stored, and provenance is added by
itself. A token is no way around it: npm
[ends direct publishing with granular tokens in January 2027](https://docs.npmjs.com/about-access-tokens).

**Do this just before pushing a tag.** npm drops a new entry that has not
published anything within 2 days.

1. On npmjs.com, for **each** of the three packages: Settings → Trusted
   publishing → GitHub Actions.

   | Field | Value |
   |---|---|
   | Organization or user | `ThisaST` |
   | Repository | `UI-Reflect` |
   | Workflow filename | `release.yml` |
   | Environment name | `npm` |
   | Allowed actions | tick **npm publish**; without it the release fails |

   npm does not check the entry when you save it, and it cannot be edited: delete
   it and add it again. The same from a terminal, after `npm login`, with npm
   11.15 or later:
   ```bash
   for p in schema reflect-web mcp-server; do
     npm trust github @ui-reflect/$p --file release.yml --repo ThisaST/UI-Reflect --env npm --allow-publish
   done
   ```
2. Optional: to approve each publish by hand, create an environment named `npm`
   in the GitHub repository's settings and add yourself as a required reviewer.
   Without it, a pushed tag publishes as soon as the tests pass.
3. After the first release from a tag has worked, set each package to "Require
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
3. Merge the bump, then tag that commit on `main` and push the tag:
   ```bash
   git fetch origin && git tag v<version> origin/main && git push origin v<version>
   ```
   [`release.yml`](.github/workflows/release.yml) checks that the tag matches the
   packages, runs the tests, packs, and publishes those same tarballs.
4. If it broke off half way, run the failed job again: versions that are already
   on npm are skipped.

CI does the packing, the dry run and the install test on every pull request.

## Gate before announcing

The development plan's Phase 5 publicity (blog post, HN, MCP and agent-framework
Discords) waits on the Phase 4 go/no-go gate holding at headline scale. Publish
the numbers either way: see `packages/bench/report/` and the README's caveats.
