#!/usr/bin/env bash
# ci-deploy.sh <version>: the GitLab CI deploy job (.gitlab-ci.yml), run on the app server by its
# shell runner, from the repo checkout. The build job has already built inventory-app:<version> here.
#
# Same steps as `pnpm run deploy`'s remote part (scripts/deploy-lib.mjs, remoteScript): copy
# compose.yaml and the server scripts, record APP_VERSION (keeping PREVIOUS_APP_VERSION for
# scripts/rollback.sh), start it, keep only the last two images. Then it waits for the app's
# health check, so a failed start or migration fails the pipeline.
# APKs aren't built in CI; whatever is in <dir>/apk is left as it is.
set -euo pipefail

version=${1:?usage: ci-deploy.sh <version>}
DIR=${INVENTORY_DIR:-/srv/inventory}

env_get() { grep -E "^$1=" "$DIR/.env" | tail -1 | cut -d= -f2- || true; }
env_set() {
  if grep -qE "^$1=" "$DIR/.env"; then sed -i "s|^$1=.*|$1=$2|" "$DIR/.env"; else echo "$1=$2" >> "$DIR/.env"; fi
}
compose() { docker compose --project-directory "$DIR" -f "$DIR/compose.yaml" --env-file "$DIR/.env" "$@"; }

if [[ ! -f $DIR/.env ]] || [[ -z $(env_get POSTGRES_PASSWORD) ]]; then
  echo "$DIR/.env with POSTGRES_PASSWORD is missing: see README.md, \"Deploying with GitLab CI\"." >&2
  exit 1
fi
docker image inspect "inventory-app:$version" > /dev/null

echo "› Copying compose.yaml and the server scripts to $DIR"
mkdir -p "$DIR/scripts" "$DIR/apk"
cp compose.yaml "$DIR/compose.yaml"
cp scripts/restore.sh scripts/rollback.sh "$DIR/scripts/"
chmod +x "$DIR"/scripts/*.sh

current=$(env_get APP_VERSION)
if [[ $current != "$version" ]]; then env_set PREVIOUS_APP_VERSION "$current"; fi
env_set APP_VERSION "$version"
previous=$(env_get PREVIOUS_APP_VERSION)

echo "› Starting $version (previous: ${previous:-none})"
compose up -d

# start.sh takes a backup and runs migrations before serving, so allow a few minutes.
container=$(compose ps -q app)
for _ in $(seq 1 60); do
  health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$container" 2>/dev/null || echo missing)
  [[ $health == healthy ]] && break
  sleep 5
done
if [[ $health != healthy ]]; then
  echo "✗ The app isn't healthy (status: $health). Its last log lines:" >&2
  compose logs --tail 100 app >&2 || true
  [[ -f $DIR/MIGRATION_FAILED ]] && echo "A migration failed: run $DIR/scripts/rollback.sh on the server." >&2
  exit 1
fi

echo "› Removing old images (keeping $version and ${previous:-none})"
for tag in $(docker images inventory-app --format '{{.Tag}}'); do
  if [[ $tag != "$version" && $tag != "$previous" ]]; then docker image rm "inventory-app:$tag" || true; fi
done
docker image prune -f > /dev/null

echo "✓ Deployed $version"
