#!/usr/bin/env bash
#
# Обновление установленного сервиса одной командой с предварительным бэкапом:
#   bash update.sh
#   bash update.sh /opt/beta-schedule
#
set -Eeuo pipefail

DEFAULT_DIR="/opt/beta-schedule"
if [ $# -ge 1 ] && [ -n "${1:-}" ]; then
  PROJECT_DIR="$1"
elif [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "$(dirname "${BASH_SOURCE[0]}")/docker-compose.yml" ]; then
  PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
else
  PROJECT_DIR="$DEFAULT_DIR"
fi
BACKUP_FILE="${BACKUP_FILE:-$HOME/schedule-backup-update-$(date +%Y-%m-%d_%H%M%S).tgz}"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m  !\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

rollback_hint() {
  printf 'Откат кода:   git checkout %s && %s up -d --build\n' "$PREVIOUS_COMMIT" "${COMPOSE[*]}" >&2
  printf 'Откат данных: tar xzf "%s" -C "%s" && %s up -d\n' "$BACKUP_FILE" "$PROJECT_DIR" "${COMPOSE[*]}" >&2
}

[ -d "$PROJECT_DIR" ] || fail "Каталог не найден: $PROJECT_DIR"
cd "$PROJECT_DIR"

[ -f docker-compose.yml ] || fail "В $PROJECT_DIR нет docker-compose.yml"
[ -f .env ] || fail "В $PROJECT_DIR нет .env (сначала запустите install.sh)"
command -v git >/dev/null 2>&1 || fail "git не установлен"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  fail "$PROJECT_DIR не является git-репозиторием."
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  fail "В репозитории есть незакоммиченные изменения. Сохраните или отмените их перед обновлением."
fi

DOCKER=()
if ! docker info >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
  DOCKER=(sudo)
fi

if "${DOCKER[@]}" docker compose version >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker-compose)
else
  fail "Docker Compose не найден."
fi

APP_PORT="$(sed -n 's/^PORT=\([0-9][0-9]*\)$/\1/p' .env | tail -n 1)"
APP_PORT="${APP_PORT:-3010}"

PREVIOUS_COMMIT="$(git rev-parse HEAD)"
log "Текущая версия: ${PREVIOUS_COMMIT:0:10}"
log "Создаю резервную копию перед обновлением..."
if ! bash "$PROJECT_DIR/backup.sh" "$PROJECT_DIR" "$BACKUP_FILE"; then
  fail "Резервная копия не создана — обновление остановлено."
fi
ok "Резервная копия: $BACKUP_FILE"

log "Загружаю обновления из git..."
git fetch --prune
if ! git pull --ff-only; then
  fail "git pull завершился ошибкой. Данные не затронуты; бэкап: $BACKUP_FILE"
fi
ok "Код обновлён: $(git rev-parse --short HEAD)"

log "Пересобираю и запускаю контейнер..."
if ! "${COMPOSE[@]}" up -d --build; then
  "${COMPOSE[@]}" logs --tail=100 || true
  rollback_hint
  fail "Не удалось собрать или запустить контейнер."
fi

log "Проверяю готовность сервера и SQLite..."
READY=0
for _ in $(seq 1 120); do
  if curl -fsS --max-time 3 "http://127.0.0.1:${APP_PORT}/api/health/db" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" != "1" ]; then
  "${COMPOSE[@]}" logs --tail=100 || true
  rollback_hint
  fail "Приложение не ответило за 120 секунд. Бэкап сохранён: $BACKUP_FILE"
fi

ok "Сервис успешно обновлён и работает на порту ${APP_PORT}."
echo ""
echo "Бэкап до обновления: $BACKUP_FILE"
echo "Откат кода:   git checkout $PREVIOUS_COMMIT && ${COMPOSE[*]} up -d --build"
echo "Откат данных: tar xzf \"$BACKUP_FILE\" -C \"$PROJECT_DIR\" && ${COMPOSE[*]} up -d"
