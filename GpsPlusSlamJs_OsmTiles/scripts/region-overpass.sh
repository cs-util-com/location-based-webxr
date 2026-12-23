#!/usr/bin/env bash
# A temporary local Overpass server holding one regional extract, the source
# build-region.ts asks. See region-overpass.sh.md.
set -euo pipefail
# Git Bash on Windows must not rewrite the container's own paths.
export MSYS_NO_PATHCONV=1

IMAGE="docker.io/wiktorn/overpass-api:v0.7.62.11@sha256:aa5f8e2a62ab89fc866ae0b6911166757551a5d2c9d072faa235a71781fd2ec9"
NAME="${REGION_OVERPASS_NAME:-osm-region-overpass}"
PORT="${REGION_OVERPASS_PORT:-12345}"
URL="http://127.0.0.1:$PORT/api/interpreter"
WAIT_SECONDS="${REGION_OVERPASS_WAIT_SECONDS-300}"
LIMITS=(--cpus "${REGION_OVERPASS_CPUS:-4}" --memory "${REGION_OVERPASS_MEMORY:-8g}")

usage() {
  echo "usage: region-overpass.sh import <folder> <file.osm.pbf> | start | stats | remove" >&2
  exit 2
}

# The web server is up before the database, so only an answer with a data time
# counts. A proxy of this computer must not be asked for its own address.
answers() {
  local body
  body=$(curl -fsS --noproxy '*' --max-time 10 \
    --data-urlencode 'data=[out:json];node(1);out;' "$URL" 2>/dev/null) &&
    [[ "$body" =~ \"timestamp_osm_base\":\ *\"[0-9] ]]
}

case "${1:-}" in
import)
  [[ $# -eq 3 ]] || usage
  docker volume create "$NAME" >/dev/null
  # The data age is the extract's own replication time: it becomes every
  # tile's timestamp_osm_base, so without it the import must fail.
  docker run --rm --name "$NAME-import" --network none "${LIMITS[@]}" \
    -v "$2:/extract:ro" -v "$NAME:/db" --entrypoint bash "$IMAGE" -euo pipefail -c '
      file="/extract/$1"
      [[ ! -e /db/init_done ]] || { echo "the volume holds a database already" >&2; exit 1; }
      rm -rf /db/db && mkdir -p /db/db
      base=$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$file")
      [[ "$base" =~ ^[0-9-]{10}T[0-9:]{8}Z$ ]] || { echo "no data time in $file" >&2; exit 1; }
      echo "data time $base"
      osmium cat --no-progress -f osm -o - "$file" |
        /app/bin/update_database --db-dir=/db/db --version="$base" \
          --compression-method=gz --flush-size=8 | tail -n 3
      chown -R overpass:overpass /db/db
      touch /db/init_done
      echo "import seconds $SECONDS"
      echo "database bytes $(du -sb /db/db | cut -f1)"
      echo "peak memory bytes, file cache included: $(cat /sys/fs/cgroup/memory.peak)"
    ' _ "$3"
  ;;
start)
  if ! [[ "$WAIT_SECONDS" =~ ^(0|[1-9][0-9]*)$ ]]; then
    echo "REGION_OVERPASS_WAIT_SECONDS is no whole number of seconds: $WAIT_SECONDS" >&2
    exit 2
  fi
  # Without it every question would look like a server that does not answer.
  command -v curl >/dev/null || {
    echo "start needs curl" >&2
    exit 1
  }
  # The image sets an uninitialised volume up by itself, from the planet's
  # public data. Only a finished import leaves the marker.
  if ! docker volume inspect "$NAME" >/dev/null 2>&1 ||
    ! docker run --rm --network none -v "$NAME:/db:ro" --entrypoint test \
      "$IMAGE" -e /db/init_done; then
    echo "volume $NAME holds no finished import" >&2
    exit 1
  fi
  # A restart of the computer leaves the stopped container, and its name.
  # Without -f a running one stays, and the run below names the conflict.
  docker rm "$NAME" >/dev/null 2>&1 || true
  # Reachable from this computer only, no updates, no area tables.
  docker run -d --name "$NAME" "${LIMITS[@]}" -p "127.0.0.1:$PORT:80" \
    -v "$NAME:/db" -e OVERPASS_USE_AREAS=false -e OVERPASS_RATE_LIMIT=0 \
    -e OVERPASS_STOP_AFTER_INIT=false "$IMAGE" >/dev/null
  began=$SECONDS
  until answers; do
    if ((SECONDS - began >= WAIT_SECONDS)); then
      echo "no answer after $WAIT_SECONDS s from $URL; see: docker logs $NAME" >&2
      echo "the container was left as it is; to start again: docker stop $NAME" >&2
      exit 1
    fi
    sleep 2
  done
  echo "$URL"
  ;;
stats)
  docker exec "$NAME" sh -c 'echo "peak memory bytes, file cache included: $(cat /sys/fs/cgroup/memory.peak)"; grep -E "^(anon|file|shmem) " /sys/fs/cgroup/memory.stat'
  ;;
remove)
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$NAME"
  ;;
*) usage ;;
esac
