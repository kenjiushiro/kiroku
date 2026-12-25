#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
test "$(id -u)" != 0 || { echo "Usá una cuenta sin privilegios de root."; exit 1; }
mkdir -p .local/nas/private
set -C
cat > .env.nas <<CONFIG
KIROKU_UID=$(id -u)
KIROKU_GID=$(id -g)
POSTGRES_PASSWORD=$(openssl rand -hex 32)
KIROKU_PASSWORD=$(openssl rand -hex 32)
GOOGLE_CLIENT_ID=
KIROKU_ORIGIN=
KIROKU_AGENT_NETWORK=
OWNER_EMAIL=
CONFIG
echo "Completá .env.nas antes de levantar el servicio."
