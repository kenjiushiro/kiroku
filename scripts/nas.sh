#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
exec docker compose --env-file .env.nas -f compose.nas.yaml "$@"
