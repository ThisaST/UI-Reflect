#!/usr/bin/env bash
# Publish the tarballs made by scripts/pack.sh, in order. A version that is
# already on npm is skipped, so a release that broke off can be run again.
#   scripts/publish.sh <dir> --dry-run
#   scripts/publish.sh <dir>
set -euo pipefail
dir="${1:?usage: scripts/publish.sh <dir> [--dry-run]}"
dry="${2:-}"
case "$dry" in ""|--dry-run) ;; *) echo "unknown option $dry" >&2; exit 1 ;; esac
shopt -s nullglob
files=("$dir"/[0-9]-ui-reflect-*.tgz)
[ "${#files[@]}" -eq 3 ] || { echo "expected 3 tarballs in $dir, found ${#files[@]}" >&2; exit 1; }
for f in "${files[@]}"; do
  f="$(cd "$(dirname "$f")" && pwd)/$(basename "$f")"
  manifest=$(tar xzOf "$f" package/package.json)
  spec=$(node -p 'const p = JSON.parse(process.argv[1]); `${p.name}@${p.version}`' "$manifest")
  case "$manifest" in *'"workspace:'*) echo "$spec still has a workspace: dependency" >&2; exit 1 ;; esac
  if [ -n "$(npm view "$spec" version 2>/dev/null || true)" ]; then
    echo "$spec is already on npm, skipped"; continue
  fi
  npm publish "$f" --access public ${dry:+"$dry"}
done
