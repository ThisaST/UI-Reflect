#!/usr/bin/env bash
# Pack the three published packages into <dir>, in the order they must be
# published (each depends on the ones before it). pnpm rewrites workspace:* to
# the real version. Build first.
#   scripts/pack.sh <dir>
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:?usage: scripts/pack.sh <dir>}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
n=1
version=""
for p in schema reflect-web mcp-server; do
  v=$(node -p "require('./packages/$p/package.json').version")
  if [ -n "$version" ] && [ "$v" != "$version" ]; then
    echo "packages/$p is $v but the others are $version" >&2; exit 1
  fi
  version="$v"
  test -f "packages/$p/dist/index.js" || { echo "packages/$p is not built" >&2; exit 1; }
  (cd "packages/$p" && pnpm pack --pack-destination "$out" > /dev/null)
  mv "$out/ui-reflect-$p-$v.tgz" "$out/$n-ui-reflect-$p-$v.tgz"
  n=$((n + 1))
done
ls -l "$out"
