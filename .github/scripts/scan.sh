#!/usr/bin/env bash
set -euo pipefail

title='The daily vulnerability scan needs attention'
open=$(gh api --method GET "repos/$GITHUB_REPOSITORY/issues" -f creator='github-actions[bot]' \
  --jq "map(select(.title == \"$title\"))[0].number // empty")

if report=$(bun audit 2>&1 || { sleep 60; bun audit 2>&1; }); then
  echo "$report"
  [[ -z "$open" ]] || gh issue close "$open" --comment 'The scan is clean again.'
  exit 0
fi

echo "$report"
[[ -z "$open" ]] || exit 0

gh issue create --title "$title" --assignee "$GITHUB_REPOSITORY_OWNER" --body "\
\`bun audit\` found known vulnerabilities in the installed packages, or could not run:

> $(grep -m1 -E '^(error|[0-9]+ vulnerabilit)' <<< "$report" || echo 'See the log of the scan.')

Run \`bun audit\` for the details and \`bun audit fix\` to update them. This issue closes itself once the scan is clean."
