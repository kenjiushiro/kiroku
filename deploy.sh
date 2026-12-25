#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
test -f .env.nas || { echo "Falta .env.nas. Consultá docs/nas.md" >&2; exit 1; }
mkdir -p .local
exec 9>.local/deploy.lock
flock -n 9 || { echo "Ya hay un despliegue en curso" >&2; exit 1; }
revision=$(git rev-parse HEAD)
check_revision() {
  [[ $(git branch --show-current) == main && $(git rev-parse origin/main) == "$revision" &&
     $(git rev-parse HEAD) == "$revision" ]] && git diff --quiet HEAD -- ||
    { echo "Se requiere main limpia y sincronizada con origin/main" >&2; exit 1; }
}
check_revision
nas() { sh scripts/nas.sh "$@"; }
nas config -q
image="kiroku:$revision"
git -c tar.umask=0022 archive "$revision" | docker build --label "org.opencontainers.image.revision=$revision" -t "$image" -

# La demo comparte sólo el loopback de un PostgreSQL temporal sin red externa.
(
  name=kiroku-verify-$$
  docker run --rm -d --name "$name" --network none --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=kiroku -e POSTGRES_DB=kiroku \
    postgres:17-alpine -p 55439 >/dev/null
  trap 'docker stop "$name" >/dev/null' EXIT
  for attempt in {1..45}; do
    if docker exec "$name" pg_isready -q -h 127.0.0.1 -U kiroku -p 55439; then break; fi
    sleep 1
  done
  docker run --rm --network container:"$name" --tmpfs /app/.local:mode=1777 \
    -e TEST_OCR=1 -e NODE_ENV=development -e AUTH_MODE=demo -e DATABASE_URL=postgresql://kiroku@127.0.0.1:55439/kiroku \
    -v "$PWD/tests:/app/tests:ro" "$image" sh -ec '
      ./node_modules/.bin/prisma migrate deploy
      node --import tsx apps/api/main.ts &
      node -e "let tries=45; (async()=>{while(tries--){try{await fetch(\"http://127.0.0.1:4317/auth/session\");return}catch{await new Promise(r=>setTimeout(r,1000))}}process.exit(1)})()"
      node --import tsx --test tests/local.test.ts tests/accounts.test.ts tests/dicom.test.ts tests/google.test.ts tests/pdf.test.ts tests/sharing.test.ts'
)
check_revision
services=(app)
if grep -Eq '^KIROKU_IMPORT_HASH=.+$' .env.nas; then
  grep -Eq '^KIROKU_AGENT_NETWORK=.+$' .env.nas || { echo "Falta KIROKU_AGENT_NETWORK"; exit 1; }
  services+=(kiroku-ingest)
  docker tag "$image" kiroku:ingest
fi
docker tag "$image" kiroku:nas
nas up -d --wait --no-build --no-recreate db
# Older processes cannot safely serve requests during the account migration.
if [[ ${KIROKU_PAUSE_FOR_MIGRATION:-0} == 1 ]]; then
  nas --profile agent stop -t 120 "${services[@]}"
fi
nas run --rm --no-deps migrate
nas --profile agent up -d --wait --wait-timeout 90 --no-deps --no-build "${services[@]}"
nas exec -T app node --input-type=module - < scripts/check-nas.mjs
if nas --profile tunnel ps --services --status running | grep -qx cloudflared; then
  nas exec -T app node --input-type=module - --public < scripts/check-nas.mjs
fi
echo "$revision" > .local/deployed-revision
echo "Kiroku desplegado $revision"
