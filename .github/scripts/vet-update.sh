#!/usr/bin/env bash
set -euo pipefail

bun audit --audit-level=critical

git diff --unified=0 HEAD^1 -- bun.lock |
  sed -nE 's/^\+ +"[^"]+": \["((@[^/"]+\/)?[^@"]+)@([^"]+)".*/\1 \3/p' |
  sort -u |
  while read -r name version; do
    curl -fsS --retry 3 "https://registry.npmjs.org/$name" |
      jq -e --arg version "$version" \
        '.time[$version] | sub("\\.[0-9]+"; "") | fromdate < now - 3 * 86400' > /dev/null ||
      { echo "$name $version is not on npm, or came out less than 3 days ago"; exit 1; }
    echo "$name $version is more than 3 days old"
  done
