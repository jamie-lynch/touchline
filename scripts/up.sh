#!/bin/sh
# Builds and starts Touchline in Docker, on your own machine or in a Claude cloud session.
set -eu
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  if [ "$(id -u)" = 0 ] && command -v dockerd >/dev/null; then
    echo 'Starting Docker'
    # A session that was paused can leave this behind, which stops Docker starting.
    pgrep -x dockerd >/dev/null || rm -f /var/run/docker.pid
    nohup dockerd >/tmp/dockerd.log 2>&1 &
    i=0
    until docker info >/dev/null 2>&1; do
      i=$((i + 1))
      [ $i -lt 30 ] || { echo 'Docker did not start. See /tmp/dockerd.log' >&2; exit 1; }
      sleep 1
    done
  else
    echo 'Docker is not running. Start it, then try again.' >&2
    exit 1
  fi
fi

set -- -f compose.yml
CA_FILE=${CA_FILE:-/root/.ccr/ca-bundle.crt}
if [ -r "$CA_FILE" ]; then
  export CA_FILE
  set -- "$@" -f compose.cloud.yml
fi
docker compose "$@" up --build --detach --wait
echo 'Touchline is running at http://localhost:8080'
