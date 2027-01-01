#!/usr/bin/env bash
set -euo pipefail

event=$1
base=$2
head=$3

# An absent result means the caller runs its normal workload.
if [[ ! $base =~ ^[0-9a-f]{40}$ || ! $head =~ ^[0-9a-f]{40}$ ]]; then
  exit 0
fi

case "$event" in
  pull_request)
    base=$(git merge-base --all "$base" "$head") || exit 0
    [[ $base =~ ^[0-9a-f]{40}$ ]] || exit 0
    ;;
  push) ;;
  *) exit 0 ;;
esac

changed=$(mktemp)
trap 'rm -f "$changed"' EXIT
# Treat a rename as deletion plus addition so both paths must be allowed.
git diff --no-ext-diff --no-renames --name-only -z "$base" "$head" -- > "$changed" || exit 0
[[ -s $changed ]] || exit 0

while IFS= read -r -d '' path; do
  case "$path" in
    README.md|docs/cloudflare-analytics.md|docs/preflight.md) ;;
    *) exit 0 ;;
  esac
done < "$changed"

echo 'docs_only=true'
