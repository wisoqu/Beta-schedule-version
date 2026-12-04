#!/usr/bin/env bash
#
# Резервная копия базы SQLite (data/) и настроек (.env).
#
# Кратко останавливает контейнер, чтобы WAL-файлы SQLite были согласованными,
# упаковывает data/ и .env в архив с правами 600 и запускает сервис обратно.
#
# Использование:
#   bash backup.sh
#   bash backup.sh /opt/beta-schedule
#   bash backup.sh /opt/beta-schedule /root/schedule-backup.tgz
#
set -Eeuo pipefail

PROJECT_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
ARCHIVE="${2:-$HOME/schedule-backup-$(date +%Y-%m-%d_%H%M%S).tgz}"

if [ ! -f "$PROJECT_DIR/docker-compose.yml" ] || [ ! -f "$PROJECT_DIR/.env" ]; then
  echo "Ошибка: в $PROJECT_DIR нет docker-compose.yml и/или .env." >&2
  echo "Укажите каталог установки: bash backup.sh /opt/beta-schedule" >&2
  exit 1
fi

cd "$PROJECT_DIR"

DOCKER=()
if ! docker info >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
  DOCKER=(sudo)
fi

if "${DOCKER[@]}" docker compose version >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker-compose)
else
  echo "Ошибка: Docker Compose не найден." >&2
  exit 1
fi

STOPPED=0
restart_app() {
  if [ "$STOPPED" = "1" ]; then
    echo "Запускаем приложение обратно..."
    "${COMPOSE[@]}" start >/dev/null 2>&1 || "${COMPOSE[@]}" up -d >/dev/null 2>&1 || true
  fi
}
trap restart_app EXIT

echo "Останавливаем контейнер для согласованной копии базы..."
"${COMPOSE[@]}" stop
STOPPED=1

mkdir -p "$PROJECT_DIR/data"
echo "Создаём архив: $ARCHIVE"
mkdir -p "$(dirname "$ARCHIVE")"
tar czf "$ARCHIVE" -C "$PROJECT_DIR" data .env
chmod 600 "$ARCHIVE"

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo "Готово: $ARCHIVE ($SIZE)"

restart_app
STOPPED=0
trap - EXIT
echo "Приложение снова запущено."
