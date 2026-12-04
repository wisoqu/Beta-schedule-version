#!/bin/sh
set -eu

DATA_DIR="${DATA_DIR:-/app/data}"
case "$DATA_DIR" in
  /*) ;;
  *) DATA_DIR="/app/${DATA_DIR#./}" ;;
esac
mkdir -p "$DATA_DIR"

if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR"
  exec su-exec node "$@"
fi

exec "$@"
