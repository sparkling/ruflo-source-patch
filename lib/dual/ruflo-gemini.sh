#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/ruflo-gemini.mjs" "$@"
