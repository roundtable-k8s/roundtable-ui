#!/usr/bin/env bash
# Refreshes openapi.json from the gateway's OpenAPI document and records the commit.
# Usage: refresh-openapi.sh <gateway-base-url> <bearer-token> <roundtable-commit-sha>
#   e.g. refresh-openapi.sh http://localhost:8080 "$TOKEN" "$(git -C ~/roundtable rev-parse HEAD)"
# The document is the gateway's `GET /openapi.json`; `jq -S` keeps the diff stable.
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
curl -fsS -H "Authorization: Bearer $2" "$1/openapi.json" | jq -S . > "$dir/openapi.json"
printf '%s\n' "$3" > "$dir/openapi.commit"
