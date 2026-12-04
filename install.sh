#!/usr/bin/env bash
#
# Менеджер установки «Доска школьного расписания» (Production).
#
# Установка одной командой на Ubuntu/Debian (включая сервер, где уже работает
# другой проект на порту 443, например Interactive Calendar на soqu.duckdns.org):
#   bash <(curl -Ls https://raw.githubusercontent.com/wisoqu/Beta-schedule-version/main/install.sh)
#
# Неинтерактивный режим (для автоматизации и тестов):
#   bash install.sh --yes --dir /opt/beta-schedule --port 3010 \
#     --admin-login admin --admin-password 'длинный-уникальный-пароль' \
#     --domain schedule.example.org --email admin@example.org
#
if [ -z "${BASH_VERSION:-}" ]; then
  echo "Ошибка: установщик требует bash. Запустите: bash install.sh" >&2
  exit 1
fi

set -Eeuo pipefail

export DEBIAN_FRONTEND=noninteractive

# ------------------------------------------------------------------------------
# Оформление и логирование
# ------------------------------------------------------------------------------
if [ -t 1 ]; then
  GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
  RED='\033[0;31m'; BOLD='\033[1m'; NC='\033[0m'
else
  GREEN=''; YELLOW=''; CYAN=''; RED=''; BOLD=''; NC=''
fi

log_info() { printf '%b\n' "${GREEN}$*${NC}"; }
log_step() { printf '%b\n' "${GREEN}${BOLD}$*${NC}"; }
log_ok()   { printf '%b\n' "${GREEN}  ✓ $*${NC}"; }
log_warn() { printf '%b\n' "${YELLOW}  ! $*${NC}"; }
log_err()  { printf '%b\n' "${RED}$*${NC}" >&2; }

# ------------------------------------------------------------------------------
# Значения по умолчанию
# ------------------------------------------------------------------------------
REPO_URL="${REPO_URL:-https://github.com/wisoqu/Beta-schedule-version.git}"
INSTALL_REF="${INSTALL_REF:-main}"
DEFAULT_INSTALL_DIR="${INSTALL_DIR:-/opt/beta-schedule}"
DEFAULT_APP_PORT="3010"
APP_PORT="${APP_PORT:-}"
HEALTH_WAIT_SECONDS="${HEALTH_WAIT_SECONDS:-90}"

INSTALL_DIR="${INSTALL_DIR:-}"
DOMAIN_NAME="${DOMAIN:-}"
CERT_EMAIL="${CERT_EMAIL:-}"
ADMIN_LOGIN_IN="${ADMIN_LOGIN:-}"
ADMIN_PASS_IN="${ADMIN_PASSWORD:-}"
ASSUME_YES="${ASSUME_YES:-0}"
CONFIGURE_SWAP="${CONFIGURE_SWAP:-ask}"
SKIP_SSL="${SKIP_SSL:-0}"
RECONFIGURE_ENV="${RECONFIGURE_ENV:-ask}"
SETUP_AUTOBACKUP="${SETUP_AUTOBACKUP:-ask}"

NGINX_SITES_AVAILABLE_DIR="${NGINX_SITES_AVAILABLE_DIR:-/etc/nginx/sites-available}"
NGINX_SITES_ENABLED_DIR="${NGINX_SITES_ENABLED_DIR:-/etc/nginx/sites-enabled}"
LETSENCRYPT_LIVE_DIR="${LETSENCRYPT_LIVE_DIR:-/etc/letsencrypt/live}"
NGINX_SITE_NAME="${NGINX_SITE_NAME:-beta-schedule}"

SUDO=()
COMPOSE=()
INSTALL_LOG_FILE="${INSTALL_LOG_FILE:-}"
GENERATED_ADMIN_PASS=0

usage() {
  cat <<'USAGE'
Использование: bash install.sh [параметры]

Параметры:
  -y, --yes                   Не задавать вопросов, использовать безопасные значения по умолчанию
      --dir ПУТЬ              Каталог установки (по умолчанию /opt/beta-schedule)
      --port ПОРТ             Внутренний порт контейнера на сервере (по умолчанию 3010; автопоиск при занятости)
      --admin-login ЛОГИН     Логин первого администратора (по умолчанию admin)
      --admin-password ПАРОЛЬ Пароль администратора (минимум 10 символов; при --yes сгенерируется автоматически)
      --domain ДОМЕН          Домен для публикации на 443 порту (Nginx + Let's Encrypt)
      --email АДРЕС           Email для уведомлений Let's Encrypt (необязательно)
      --ref ВЕТКА             Ветка или коммит репозитория (по умолчанию main)
      --no-ssl                Не настраивать домен, Nginx и SSL-сертификаты
      --no-swap               Не предлагать создание файла подкачки (SWAP)
      --auto-backup           Включить ежедневное резервное копирование в cron
      --no-backup             Не предлагать настройку автоматического бэкапа
      --reconfigure-env       Пересоздать существующий файл .env
  -h, --help                  Показать эту справку

Примеры:
  bash install.sh
  bash install.sh --domain raspisanie.example.org --email admin@example.org
  bash install.sh --yes --domain raspisanie.example.org --email admin@example.org
USAGE
}

need_arg() {
  if [ $# -lt 2 ] || [ -z "$2" ]; then
    log_err "Параметру $1 требуется значение."
    exit 2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes) ASSUME_YES=1; shift ;;
    --dir) need_arg "$@"; INSTALL_DIR="$2"; shift 2 ;;
    --port) need_arg "$@"; APP_PORT="$2"; shift 2 ;;
    --admin-login) need_arg "$@"; ADMIN_LOGIN_IN="$2"; shift 2 ;;
    --admin-password) need_arg "$@"; ADMIN_PASS_IN="$2"; shift 2 ;;
    --domain) need_arg "$@"; DOMAIN_NAME="$2"; shift 2 ;;
    --email) need_arg "$@"; CERT_EMAIL="$2"; shift 2 ;;
    --ref) need_arg "$@"; INSTALL_REF="$2"; shift 2 ;;
    --no-ssl) SKIP_SSL=1; shift ;;
    --no-swap) CONFIGURE_SWAP=0; shift ;;
    --auto-backup) SETUP_AUTOBACKUP=1; shift ;;
    --no-backup) SETUP_AUTOBACKUP=0; shift ;;
    --reconfigure-env) RECONFIGURE_ENV=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) log_err "Неизвестный параметр: $1"; echo; usage; exit 2 ;;
  esac
done

# ------------------------------------------------------------------------------
# Журнал установки + перехват ошибок
# ------------------------------------------------------------------------------
if [ -z "$INSTALL_LOG_FILE" ]; then
  if [ -w /var/log ] || [ "$(id -u)" = "0" ]; then
    INSTALL_LOG_FILE="/var/log/beta-schedule-install.log"
  else
    INSTALL_LOG_FILE="${HOME:-/tmp}/beta-schedule-install.log"
  fi
fi

exec > >(tee -a "$INSTALL_LOG_FILE") 2>&1

on_error() {
  local exit_code=$?
  echo
  log_err "==============================================================="
  log_err " Установка прервана (код ${exit_code})."
  log_err " Команда: ${BASH_COMMAND}"
  log_err " Журнал:  ${INSTALL_LOG_FILE}"
  if [ -n "${INSTALL_DIR:-}" ] && [ -d "${INSTALL_DIR:-}" ]; then
    log_err " Логи:    cd ${INSTALL_DIR} && docker compose logs --tail=100"
  fi
  log_err "==============================================================="
  exit "$exit_code"
}
trap on_error ERR

# ------------------------------------------------------------------------------
# Интерактивный ввод через /dev/tty (чтобы работало даже при curl ... | bash)
# ------------------------------------------------------------------------------
HAS_TTY=0
if [ "$ASSUME_YES" != "1" ]; then
  if { exec 3<>/dev/tty; } 2>/dev/null; then
    HAS_TTY=1
  fi
fi

if [ "$ASSUME_YES" != "1" ] && [ "$HAS_TTY" != "1" ]; then
  log_err "Нет доступного терминала для интерактивных вопросов."
  log_err "Запустите установщик с флагом --yes, например:"
  log_err "  bash install.sh --yes --domain schedule.example.org --email admin@example.org"
  exit 2
fi

prompt_input() {
  local prompt_text="$1"
  local var_name="$2"
  local default_val="${3:-}"
  local input_val=""

  if [ "$ASSUME_YES" = "1" ]; then
    printf -v "$var_name" '%s' "$default_val"
    return 0
  fi

  printf "%b" "$prompt_text"
  if ! IFS= read -r input_val <&3; then
    printf "\n"
    log_err "Ввод с терминала прерван."
    exit 2
  fi

  if [ -z "$input_val" ] && [ -n "$default_val" ]; then
    input_val="$default_val"
  fi
  printf -v "$var_name" '%s' "$input_val"
}

prompt_secret() {
  local prompt_text="$1"
  local var_name="$2"
  local input_val=""

  if [ "$ASSUME_YES" = "1" ]; then
    printf -v "$var_name" ''
    return 0
  fi

  printf "%b" "$prompt_text"
  if ! IFS= read -rs input_val <&3; then
    printf "\n"
    log_err "Ввод с терминала прерван."
    exit 2
  fi
  printf "\n"
  printf -v "$var_name" '%s' "$input_val"
}

ask_yes_no() {
  local prompt_text="$1"
  local default_val="${2:-Y}"
  local answer=""
  prompt_input "$prompt_text" answer "$default_val"
  [[ "$answer" =~ ^[YyДд] ]]
}

# ------------------------------------------------------------------------------
# Вспомогательные функции (.env, порты, домены, apt)
# ------------------------------------------------------------------------------
generate_password() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 16
  else
    LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16
  fi
}

format_env_val() {
  local val="$1"
  if [ -z "$val" ]; then
    printf ''
  elif [[ "$val" =~ ^[a-zA-Z0-9._@:/+-]+$ ]]; then
    printf '%s' "$val"
  elif [[ "$val" == *'$'* || "$val" == *'`'* ]] && [[ "$val" != *"'"* ]]; then
    printf "'%s'" "$val"
  else
    val="${val//\\/\\\\}"
    val="${val//\"/\\\"}"
    printf '"%s"' "$val"
  fi
}

normalize_domain() {
  local raw="$1"
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"
  raw="${raw#http://}"
  raw="${raw#https://}"
  raw="${raw%%/*}"
  raw="${raw%%:*}"
  raw="${raw,,}"
  printf '%s' "$raw"
}

is_valid_domain() {
  [[ "$1" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$ ]]
}

is_valid_email() {
  [[ "$1" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]
}

is_port_in_use() {
  local p="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "(^|:)${p}$" && return 0
  elif command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | awk '{print $4}' | grep -qE "(^|:)${p}$" && return 0
  fi
  return 1
}

find_free_port() {
  local candidate="${1:-3010}"
  while [ "$candidate" -lt 65000 ]; do
    if ! is_port_in_use "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
    candidate=$((candidate + 1))
  done
  printf '%s' "$1"
}

who_owns_port_443() {
  if command -v ss >/dev/null 2>&1; then
    local line
    line="$("${SUDO[@]}" ss -ltnp 'sport = :443' 2>/dev/null | tail -n +2 | head -n 1 || true)"
    if [ -z "$line" ]; then
      printf 'free'
    elif printf '%s' "$line" | grep -qi 'nginx'; then
      printf 'nginx'
    elif printf '%s' "$line" | grep -qi 'caddy'; then
      printf 'caddy'
    elif printf '%s' "$line" | grep -qiE 'docker|traefik'; then
      printf 'other-proxy'
    else
      printf 'other'
    fi
  else
    printf 'unknown'
  fi
}

list_existing_nginx_domains() {
  local dir="$NGINX_SITES_ENABLED_DIR"
  [ -d "$dir" ] || dir="$NGINX_SITES_AVAILABLE_DIR"
  [ -d "$dir" ] || return 0
  grep -hE '^[[:space:]]*server_name[[:space:]]+' "$dir"/* 2>/dev/null \
    | sed -E 's/^[[:space:]]*server_name[[:space:]]+//; s/;.*$//' \
    | tr ' ' '\n' \
    | grep -vE '^(_|localhost|)$' \
    | sort -u \
    | tr '\n' ' ' || true
}

find_domain_conflict_in_nginx() {
  local target="$1"
  local dir="$NGINX_SITES_ENABLED_DIR"
  [ -d "$dir" ] || return 0
  local f
  for f in "$dir"/*; do
    [ -e "$f" ] || continue
    [ "$(basename "$f")" = "$NGINX_SITE_NAME" ] && continue
    if awk '
      /^[[:space:]]*server_name[[:space:]]+/ {
        sub(/^[[:space:]]*server_name[[:space:]]+/, "");
        sub(/;.*$/, "");
        for (i = 1; i <= NF; i++) print tolower($i);
      }
    ' "$f" 2>/dev/null | grep -qx "$target"; then
      printf '%s' "$f"
      return 0
    fi
  done
  return 0
}

APT_LOCK_TIMEOUT="${APT_LOCK_TIMEOUT:-300}"
APT_RETRY_DELAY="${APT_RETRY_DELAY:-10}"

apt_get() {
  "${SUDO[@]}" env DEBIAN_FRONTEND=noninteractive apt-get \
    -o "DPkg::Lock::Timeout=${APT_LOCK_TIMEOUT}" \
    -o "Acquire::Retries=3" "$@"
}

apt_update() {
  local attempt
  for attempt in 1 2 3; do
    if apt_get update -qq; then
      return 0
    fi
    log_warn "apt-get update не удался (попытка ${attempt}/3), ждём ${APT_RETRY_DELAY} секунд..."
    sleep "$APT_RETRY_DELAY"
  done
  return 1
}

DPKG_REPAIRED=0
repair_dpkg() {
  [ "$DPKG_REPAIRED" = "1" ] && return 0
  DPKG_REPAIRED=1
  log_warn "Обнаружена незавершённая операция dpkg (dpkg was interrupted)."
  log_warn "Исправляю: dpkg --configure -a..."
  local attempt
  for attempt in 1 2 3; do
    if "${SUDO[@]}" env DEBIAN_FRONTEND=noninteractive dpkg \
      --force-confdef --force-confold --configure -a </dev/null; then
      log_ok "Состояние dpkg исправлено."
      return 0
    fi
    sleep "$APT_RETRY_DELAY"
  done
  log_err "Не удалось исправить dpkg автоматически. Выполните: sudo dpkg --configure -a"
  return 1
}

apt_install() {
  local attempt delay="$APT_RETRY_DELAY" output
  for attempt in 1 2 3 4; do
    if output="$(apt_get install -y -qq "$@" 2>&1)"; then
      if [ -n "$output" ]; then printf '%s\n' "$output" >&2; fi
      return 0
    fi
    if [ -n "$output" ]; then printf '%s\n' "$output" >&2; fi
    if printf '%s' "$output" | grep -qiE "dpkg was interrupted|dpkg --configure -a"; then
      repair_dpkg || true
      continue
    fi
    if [ "$attempt" -lt 4 ]; then
      log_warn "apt-get install не удался (попытка ${attempt}/4)."
      log_warn "Возможно, пакетами занят фоновый unattended-upgrades — ждём ${delay} сек..."
      sleep "$delay"
      delay=$(( delay * 2 ))
    fi
  done
  return 1
}

read_env_value() {
  local file="$1"
  local key="$2"
  [ -f "$file" ] || return 0
  awk -F= -v k="$key" '
    $1 == k {
      sub(/^[^=]*=/, "");
      gsub(/^"|"$/, "");
      gsub(/^'\''|'\''$/, "");
      print;
      exit
    }
  ' "$file"
}

set_env_key() {
  local file="$1"
  local key="$2"
  local value="$3"
  local tmp_file
  tmp_file="$(mktemp)"
  if [ -f "$file" ]; then
    awk -v k="$key" -v v="$value" '
      BEGIN { replaced = 0 }
      $0 ~ ("^" k "=") { print k "=" v; replaced = 1; next }
      { print }
      END { if (!replaced) print k "=" v }
    ' "$file" > "$tmp_file"
  else
    printf '%s=%s\n' "$key" "$value" > "$tmp_file"
  fi
  mv "$tmp_file" "$file"
  chmod 600 "$file"
}

ensure_env_key() {
  local file="$1"
  local key="$2"
  local value="$3"
  if ! grep -q "^${key}=" "$file" 2>/dev/null; then
    set_env_key "$file" "$key" "$value"
  fi
}

# ------------------------------------------------------------------------------
# Приветствие и проверка прав
# ------------------------------------------------------------------------------
echo
log_info "================================================================="
log_info "${BOLD}   Менеджер установки «Доска школьного расписания» (Бета)   ${NC}"
log_info "================================================================="
echo "  Журнал установки: ${INSTALL_LOG_FILE}"
echo ""

if [ "$(id -u)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO=(sudo)
    log_warn "Скрипт запущен не от root — системные команды выполняются через sudo."
  else
    log_err "Ошибка: запустите скрипт от имени root или установите пакет sudo."
    exit 1
  fi
fi

if [ -n "$APP_PORT" ]; then
  if ! [[ "$APP_PORT" =~ ^[0-9]+$ ]] || [ "$APP_PORT" -lt 1 ] || [ "$APP_PORT" -gt 65535 ]; then
    log_err "Ошибка: некорректный порт приложения «${APP_PORT}» (ожидается 1–65535)."
    exit 2
  fi
fi

if [ -n "$DOMAIN_NAME" ]; then
  DOMAIN_NAME="$(normalize_domain "$DOMAIN_NAME")"
  if ! is_valid_domain "$DOMAIN_NAME"; then
    log_err "Ошибка: некорректное доменное имя «${DOMAIN_NAME}»."
    exit 2
  fi
fi

# ------------------------------------------------------------------------------
# Шаг 1. Проверка ресурсов (ОЗУ и SWAP)
# ------------------------------------------------------------------------------
log_step "[1/7] Проверка ресурсов сервера..."
if [ -f /proc/meminfo ]; then
  TOTAL_RAM_MB=$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo)
  TOTAL_SWAP_MB=$(awk '/SwapTotal/ {printf "%d", $2/1024}' /proc/meminfo)
  printf '%b\n' "  Обнаружено ОЗУ: ${BOLD}${TOTAL_RAM_MB} МБ${NC} | SWAP (подкачка): ${BOLD}${TOTAL_SWAP_MB} МБ${NC}"

  if [ "$TOTAL_RAM_MB" -lt 1800 ] && [ "$TOTAL_SWAP_MB" -lt 512 ] && [ "$CONFIGURE_SWAP" != "0" ]; then
    log_warn "На сервере менее 2 ГБ ОЗУ и не настроен файл подкачки (SWAP)."
    echo "  Для стабильной сборки Docker-образа рекомендуется подключить 2 ГБ SWAP."
    if [ "$CONFIGURE_SWAP" = "1" ] || ask_yes_no "  ${YELLOW}Создать файл подкачки (SWAP) на 2 ГБ? [Y/n]: ${NC}" "Y"; then
      if [ ! -f /swapfile ]; then
        echo "  Создание /swapfile (2 ГБ)..."
        if "${SUDO[@]}" fallocate -l 2G /swapfile 2>/dev/null || "${SUDO[@]}" dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none; then
          "${SUDO[@]}" chmod 600 /swapfile
          if "${SUDO[@]}" mkswap /swapfile >/dev/null 2>&1 && "${SUDO[@]}" swapon /swapfile >/dev/null 2>&1; then
            if ! grep -q '^/swapfile' /etc/fstab 2>/dev/null; then
              echo '/swapfile none swap sw 0 0' | "${SUDO[@]}" tee -a /etc/fstab >/dev/null
            fi
            log_ok "Файл подкачки SWAP (2 ГБ) подключен."
          else
            "${SUDO[@]}" rm -f /swapfile || true
            log_warn "Виртуализация сервера не разрешает создание SWAP. Продолжаем без него."
          fi
        else
          log_warn "Не удалось создать /swapfile. Продолжаем без SWAP."
        fi
      else
        log_ok "Файл /swapfile уже существует."
      fi
    fi
  fi
fi
echo ""

# ------------------------------------------------------------------------------
# Шаг 2. Проверка Git, curl, Docker и Docker Compose
# ------------------------------------------------------------------------------
log_step "[2/7] Проверка окружения (Git, Docker, Docker Compose)..."

if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    echo "  Устанавливаю базовые утилиты (git, curl, ca-certificates)..."
    apt_update || true
    apt_install git curl ca-certificates
  else
    log_err "Ошибка: установите пакеты git и curl вручную и повторите запуск."
    exit 1
  fi
fi

if ! command -v docker >/dev/null 2>&1; then
  log_warn "Docker не найден на этом сервере."
  if [ "$ASSUME_YES" = "1" ] || ask_yes_no "  ${YELLOW}Docker не установлен. Установить Docker автоматически сейчас? [Y/n]: ${NC}" "Y"; then
    echo "  Загружаю и устанавливаю официальный пакет Docker (get.docker.com)..."
    if ! curl -fsSL https://get.docker.com | "${SUDO[@]}" sh; then
      log_err "Не удалось установить Docker автоматически."
      log_err "Инструкция по ручной установке: https://docs.docker.com/engine/install/"
      exit 1
    fi
    if command -v systemctl >/dev/null 2>&1; then
      "${SUDO[@]}" systemctl enable --now docker || true
    fi
    log_ok "Docker успешно установлен."
  else
    log_err "Установка остановлена: для запуска контейнера необходим Docker."
    exit 1
  fi
else
  log_ok "Docker уже установлен."
  if command -v systemctl >/dev/null 2>&1; then
    "${SUDO[@]}" systemctl enable --now docker >/dev/null 2>&1 || true
  fi
fi

DOCKER=()
if ! docker info >/dev/null 2>&1; then
  DOCKER=("${SUDO[@]}")
fi

if "${DOCKER[@]}" docker compose version >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=("${DOCKER[@]}" docker-compose)
else
  log_warn "Плагин Docker Compose не обнаружен."
  if [ "$ASSUME_YES" = "1" ] || ask_yes_no "  ${YELLOW}Установить плагин Docker Compose автоматически? [Y/n]: ${NC}" "Y"; then
    if command -v apt-get >/dev/null 2>&1; then
      apt_update || true
      if apt_install docker-compose-plugin >/dev/null 2>&1 && "${DOCKER[@]}" docker compose version >/dev/null 2>&1; then
        COMPOSE=("${DOCKER[@]}" docker compose)
      elif apt_install docker-compose-v2 >/dev/null 2>&1 && "${DOCKER[@]}" docker compose version >/dev/null 2>&1; then
        COMPOSE=("${DOCKER[@]}" docker compose)
      elif apt_install docker-compose >/dev/null 2>&1 && command -v docker-compose >/dev/null 2>&1; then
        COMPOSE=("${DOCKER[@]}" docker-compose)
      else
        log_err "Ошибка: не удалось установить Docker Compose."
        exit 1
      fi
    else
      log_err "Ошибка: установите docker-compose-plugin вручную."
      exit 1
    fi
  else
    log_err "Установка остановлена: требуется Docker Compose."
    exit 1
  fi
fi
log_ok "Контейнерная среда готова (${COMPOSE[*]})."
echo ""

# ------------------------------------------------------------------------------
# Шаг 3. Папка установки и загрузка репозитория
# ------------------------------------------------------------------------------
log_step "[3/7] Подготовка каталога и исходного кода..."

if [ -z "$INSTALL_DIR" ]; then
  prompt_input "${YELLOW}  Папка установки [Enter = ${DEFAULT_INSTALL_DIR}]: ${NC}" INSTALL_DIR "$DEFAULT_INSTALL_DIR"
fi
INSTALL_DIR="${INSTALL_DIR:-$DEFAULT_INSTALL_DIR}"

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "  Каталог ${INSTALL_DIR} уже содержит git-репозиторий. Обновляю код (${INSTALL_REF})..."
  if [ -n "${SUDO[*]}" ]; then
    "${SUDO[@]}" chown -R "$(id -u):$(id -g)" "$INSTALL_DIR"
  fi
  git -c "safe.directory=$INSTALL_DIR" -C "$INSTALL_DIR" fetch --prune origin "$INSTALL_REF"
  git -c "safe.directory=$INSTALL_DIR" -C "$INSTALL_DIR" checkout "$INSTALL_REF"
  git -c "safe.directory=$INSTALL_DIR" -C "$INSTALL_DIR" pull --ff-only origin "$INSTALL_REF"
elif [ -d "$INSTALL_DIR" ] && [ -n "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ]; then
  if [ ! -f "$INSTALL_DIR/package.json" ] || [ ! -f "$INSTALL_DIR/server/index.mjs" ]; then
    log_err "Каталог ${INSTALL_DIR} не пуст и не содержит проект Доски расписания."
    log_err "Укажите другой путь (--dir) или очистите каталог."
    exit 1
  fi
  log_warn "Каталог ${INSTALL_DIR} уже существует — использую локальные файлы."
else
  "${SUDO[@]}" mkdir -p "$(dirname "$INSTALL_DIR")"
  "${SUDO[@]}" git clone --branch "$INSTALL_REF" --single-branch "$REPO_URL" "$INSTALL_DIR"
fi

if [ -n "${SUDO[*]}" ]; then
  "${SUDO[@]}" chown -R "$(id -u):$(id -g)" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR/data"
log_ok "Файлы приложения готовы в ${INSTALL_DIR}."
echo ""

# ------------------------------------------------------------------------------
# Шаг 4. Выбор порта и учётной записи администратора (.env)
# ------------------------------------------------------------------------------
log_step "[4/7] Настройка порта и учётной записи администратора..."

ENV_FILE="$INSTALL_DIR/.env"
EXISTING_PORT=""
EXISTING_LOGIN=""
if [ -f "$ENV_FILE" ]; then
  EXISTING_PORT="$(read_env_value "$ENV_FILE" PORT)"
  EXISTING_LOGIN="$(read_env_value "$ENV_FILE" ADMIN_LOGIN)"
fi

if [ -n "$ADMIN_LOGIN_IN$ADMIN_PASS_IN" ]; then
  RECONFIGURE_ENV=1
fi

CONFIGURE_ENV="Y"
if [ -f "$ENV_FILE" ] && [ "$RECONFIGURE_ENV" != "1" ]; then
  if [ "$ASSUME_YES" = "1" ]; then
    CONFIGURE_ENV="N"
  elif ! ask_yes_no "${YELLOW}  Файл настроек .env уже существует (порт ${EXISTING_PORT:-3010}). Изменить порт или учётные данные? [y/N]: ${NC}" "N"; then
    CONFIGURE_ENV="N"
  fi
fi

if [ "$CONFIGURE_ENV" = "Y" ]; then
  # Подбираем свободный дефолтный порт (например 3010, чтобы не конфликтовать с Interactive Calendar на 3000)
  SUGGESTED_PORT="${EXISTING_PORT:-$DEFAULT_APP_PORT}"
  if [ -z "$EXISTING_PORT" ] && is_port_in_use "$SUGGESTED_PORT"; then
    SUGGESTED_PORT="$(find_free_port 3011)"
  fi

  if [ -n "$APP_PORT" ]; then
    CHOSEN_PORT="$APP_PORT"
  elif [ "$ASSUME_YES" = "1" ]; then
    CHOSEN_PORT="$SUGGESTED_PORT"
  else
    echo "  Внутренний порт приложения на сервере (если на 3000 уже запущен другой сервис, порт ${SUGGESTED_PORT} свободен)."
    echo "  При подключении домена и HTTPS внешний доступ всё равно будет идти по стандартному порту 443."
    if ask_yes_no "  Использовать порт по умолчанию (${SUGGESTED_PORT})? [Y/n]: " "Y"; then
      CHOSEN_PORT="$SUGGESTED_PORT"
    else
      while true; do
        prompt_input "  Укажите желаемый порт (1024–65535): " CHOSEN_PORT "$SUGGESTED_PORT"
        if [[ "$CHOSEN_PORT" =~ ^[0-9]+$ ]] && [ "$CHOSEN_PORT" -ge 1 ] && [ "$CHOSEN_PORT" -le 65535 ]; then
          if is_port_in_use "$CHOSEN_PORT" && [ "$CHOSEN_PORT" != "${EXISTING_PORT:-}" ]; then
            log_warn "Порт ${CHOSEN_PORT} сейчас занят другим процессом на сервере."
            if ask_yes_no "  Всё равно выбрать порт ${CHOSEN_PORT}? [y/N]: " "N"; then
              break
            fi
          else
            break
          fi
        else
          log_err "  Введите число от 1 до 65535."
        fi
      done
    fi
  fi
  APP_PORT="$CHOSEN_PORT"
  log_ok "Выбран порт приложения: ${APP_PORT}"

  # Учётная запись первого администратора (завуча)
  DEFAULT_LOGIN="${ADMIN_LOGIN_IN:-${EXISTING_LOGIN:-admin}}"
  if [ -n "$ADMIN_LOGIN_IN" ] || [ "$ASSUME_YES" = "1" ]; then
    FINAL_ADMIN_LOGIN="$DEFAULT_LOGIN"
  else
    prompt_input "  Логин администратора (завуча) [Enter = ${DEFAULT_LOGIN}]: " FINAL_ADMIN_LOGIN "$DEFAULT_LOGIN"
  fi
  FINAL_ADMIN_LOGIN="${FINAL_ADMIN_LOGIN:-admin}"

  if [ -n "$ADMIN_PASS_IN" ]; then
    if [ "${#ADMIN_PASS_IN}" -lt 10 ]; then
      log_err "Ошибка: пароль --admin-password должен содержать не менее 10 символов."
      exit 2
    fi
    FINAL_ADMIN_PASS="$ADMIN_PASS_IN"
  elif [ "$ASSUME_YES" = "1" ]; then
    EXISTING_PASS="$(read_env_value "$ENV_FILE" ADMIN_PASSWORD)"
    if [ -n "$EXISTING_PASS" ] && [ "${#EXISTING_PASS}" -ge 10 ]; then
      FINAL_ADMIN_PASS="$EXISTING_PASS"
    else
      FINAL_ADMIN_PASS="$(generate_password)"
      GENERATED_ADMIN_PASS=1
    fi
  else
    echo "  Задайте пароль администратора (минимум 10 символов) или нажмите Enter для автогенерации:"
    while true; do
      prompt_secret "  Пароль администратора [Enter = сгенерировать надёжный]: " INPUT_PASS
      if [ -z "$INPUT_PASS" ]; then
        FINAL_ADMIN_PASS="$(generate_password)"
        GENERATED_ADMIN_PASS=1
        break
      elif [ "${#INPUT_PASS}" -ge 10 ]; then
        FINAL_ADMIN_PASS="$INPUT_PASS"
        break
      else
        log_err "  Пароль слишком короткий (нужно минимум 10 символов)."
      fi
    done
  fi

  PREV_BIND="$(read_env_value "$ENV_FILE" BIND_HOST)"
  PREV_TRUST="$(read_env_value "$ENV_FILE" TRUST_PROXY)"

  {
    echo "NODE_ENV=production"
    echo "PORT=${APP_PORT}"
    echo "BIND_HOST=${PREV_BIND:-0.0.0.0}"
    echo "LISTEN_HOST=0.0.0.0"
    echo "TRUST_PROXY=${PREV_TRUST:-0}"
    echo "DATA_DIR=/app/data"
    echo "ADMIN_LOGIN=$(format_env_val "$FINAL_ADMIN_LOGIN")"
    echo "ADMIN_PASSWORD=$(format_env_val "$FINAL_ADMIN_PASS")"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log_ok "Конфигурация .env сохранена."

  # Если база уже существует и пользователь явно перенастраивал учётку — обновим админа в БД после старта
  UPDATE_ADMIN_IN_DB=0
  if [ -f "$INSTALL_DIR/data/schedule.sqlite" ] && [ "$ASSUME_YES" != "1" ]; then
    if ask_yes_no "  Обновить пароль администратора «${FINAL_ADMIN_LOGIN}» в уже существующей базе данных? [y/N]: " "N"; then
      UPDATE_ADMIN_IN_DB=1
    fi
  fi
else
  if [ -n "$APP_PORT" ]; then
    set_env_key "$ENV_FILE" "PORT" "$APP_PORT"
  fi
  ensure_env_key "$ENV_FILE" "NODE_ENV" "production"
  ensure_env_key "$ENV_FILE" "PORT" "$DEFAULT_APP_PORT"
  ensure_env_key "$ENV_FILE" "BIND_HOST" "0.0.0.0"
  ensure_env_key "$ENV_FILE" "LISTEN_HOST" "0.0.0.0"
  ensure_env_key "$ENV_FILE" "TRUST_PROXY" "0"
  ensure_env_key "$ENV_FILE" "DATA_DIR" "/app/data"
  FINAL_ADMIN_LOGIN="$(read_env_value "$ENV_FILE" ADMIN_LOGIN)"
  FINAL_ADMIN_PASS="$(read_env_value "$ENV_FILE" ADMIN_PASSWORD)"
  UPDATE_ADMIN_IN_DB=0
  log_ok "Существующий файл .env сохранён."
fi

ENV_PORT="$(read_env_value "$ENV_FILE" PORT)"
if [[ "$ENV_PORT" =~ ^[0-9]+$ ]] && [ "$ENV_PORT" -ge 1 ] && [ "$ENV_PORT" -le 65535 ]; then
  APP_PORT="$ENV_PORT"
else
  APP_PORT="$DEFAULT_APP_PORT"
fi
echo ""

# ------------------------------------------------------------------------------
# Шаг 5. Сборка и запуск контейнера + проверка здоровья БД
# ------------------------------------------------------------------------------
log_step "[5/7] Сборка и запуск Docker-контейнера..."
"${COMPOSE[@]}" up -d --build

wait_for_health() {
  local seconds="${1:-$HEALTH_WAIT_SECONDS}"
  local i=0
  printf "  Ожидание готовности /api/health/db"
  while [ "$i" -lt "$seconds" ]; do
    if curl -fsS --max-time 3 "http://127.0.0.1:${APP_PORT}/api/health/db" >/dev/null 2>&1; then
      echo ""
      return 0
    fi
    printf "."
    sleep 1
    i=$((i + 1))
  done
  echo ""
  return 1
}

if wait_for_health "$HEALTH_WAIT_SECONDS"; then
  log_ok "Контейнер и SQLite успешно запущены на внутреннем порту ${APP_PORT}."
else
  log_err "Приложение не ответило на /api/health/db за ${HEALTH_WAIT_SECONDS} секунд."
  echo "  Последние строки логов контейнера:"
  "${COMPOSE[@]}" logs --tail=80 || true
  exit 1
fi

if [ "${UPDATE_ADMIN_IN_DB:-0}" = "1" ]; then
  "${COMPOSE[@]}" exec -T schedule node server/index.mjs reset-admin
  log_ok "Учётная запись администратора обновлена в базе."
fi
echo ""

# ------------------------------------------------------------------------------
# Шаг 6. Домен, соседство на 443 порту (Nginx SNI) и SSL-сертификаты Let's Encrypt
# ------------------------------------------------------------------------------
log_step "[6/7] Настройка домена и HTTPS-сертификатов (порт 443)..."

FINAL_URL=""
HTTPS_FAILED=0
FAILED_DOMAIN=""
HTTPS_ALREADY=0
EXISTING_DOMAIN=""
NGINX_CONF="${NGINX_SITES_AVAILABLE_DIR}/${NGINX_SITE_NAME}"
NGINX_LINK="${NGINX_SITES_ENABLED_DIR}/${NGINX_SITE_NAME}"

if [ -f "$NGINX_CONF" ]; then
  EXISTING_DOMAIN="$(awk '/^[[:space:]]*server_name/ {print $2; exit}' "$NGINX_CONF" | tr -d ';' || true)"
fi
EXISTING_CERT=0
if [ -n "$EXISTING_DOMAIN" ] && "${SUDO[@]}" test -f "${LETSENCRYPT_LIVE_DIR}/${EXISTING_DOMAIN}/fullchain.pem" 2>/dev/null; then
  EXISTING_CERT=1
fi

OTHER_DOMAINS="$(list_existing_nginx_domains)"
if [ -n "$OTHER_DOMAINS" ]; then
  echo "  Обнаружены уже работающие сайты в Nginx на этом сервере: ${OTHER_DOMAINS}"
  echo "  Новый домен будет добавлен отдельным виртуальным хостом (SNI) на порт 443 без остановки существующих сервисов."
fi

if [ "$SKIP_SSL" = "1" ]; then
  echo "  Настройка домена и сертификатов пропущена (--no-ssl)."
elif [ -n "$DOMAIN_NAME" ]; then
  echo "  Целевой домен: ${DOMAIN_NAME}"
elif [ "$EXISTING_CERT" = "1" ]; then
  DOMAIN_NAME="$EXISTING_DOMAIN"
  HTTPS_ALREADY=1
  log_ok "Сертификат и HTTPS уже настроены для https://${DOMAIN_NAME} — сохраняем конфигурацию."
  echo "  Чтобы сменить домен: bash ${INSTALL_DIR}/install.sh --domain новый.домен"
elif [ -n "$EXISTING_DOMAIN" ]; then
  echo "  Найден конфиг Nginx для ${EXISTING_DOMAIN}, но SSL-сертификат ещё не выпущен."
  if [ "$ASSUME_YES" = "1" ] || ask_yes_no "  Выпустить SSL-сертификат Let's Encrypt для ${EXISTING_DOMAIN}? [Y/n]: " "Y"; then
    DOMAIN_NAME="$EXISTING_DOMAIN"
  else
    FINAL_URL="http://${EXISTING_DOMAIN}"
  fi
else
  echo "  Приложение уже работает локально на порту ${APP_PORT}."
  echo "  Хотите открыть его по собственному домену на 443 порту с бесплатным SSL-сертификатом Let's Encrypt?"
  echo "  (Существующие сервисы на других доменах этого сервера продолжат работать штатно)."
  if [ "$ASSUME_YES" = "1" ]; then
    echo "  Домен не передан (--yes без --domain): оставляем прямой доступ по IP:${APP_PORT}."
  elif ask_yes_no "  ${YELLOW}Настроить домен и выпустить HTTPS-сертификат сейчас? [Y/n]: ${NC}" "Y"; then
    while true; do
      prompt_input "  На какой домен выпустить сертификат (например, schedule.school.ru): " RAW_DOMAIN ""
      NORMALIZED_DOMAIN="$(normalize_domain "$RAW_DOMAIN")"
      if ! is_valid_domain "$NORMALIZED_DOMAIN"; then
        log_err "  Некорректное доменное имя «${RAW_DOMAIN}». Пример: schedule.school.ru"
        continue
      fi
      CONFLICT_FILE="$(find_domain_conflict_in_nginx "$NORMALIZED_DOMAIN")"
      if [ -n "$CONFLICT_FILE" ]; then
        log_err "  Домен ${NORMALIZED_DOMAIN} уже занят другим сервисом в ${CONFLICT_FILE}!"
        log_err "  Укажите другой домен или поддомен, чтобы не сломать существующий сайт."
        continue
      fi
      DOMAIN_NAME="$NORMALIZED_DOMAIN"
      break
    done
    echo "  Домен принят: ${DOMAIN_NAME}"
  else
    echo "  Оставляем работу без домена (по IP:${APP_PORT}). Подключить домен можно позже повторным запуском install.sh."
  fi
fi

# Защита от перезаписи чужого домена при передаче --domain флагом
if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ]; then
  CONFLICT_FILE="$(find_domain_conflict_in_nginx "$DOMAIN_NAME")"
  if [ -n "$CONFLICT_FILE" ]; then
    log_err "Ошибка: домен ${DOMAIN_NAME} уже используется другим сайтом Nginx (${CONFLICT_FILE})."
    log_err "Чтобы оба сервиса работали на 443 порту одновременно, укажите отдельный домен или поддомен."
    exit 2
  fi
fi

if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ] && [ "$HTTPS_ALREADY" != "1" ]; then
  PORT443_OWNER="$(who_owns_port_443)"
  if [ "$PORT443_OWNER" = "caddy" ] || [ "$PORT443_OWNER" = "other-proxy" ] || [ "$PORT443_OWNER" = "other" ]; then
    log_warn "Внимание: порт 443 занят не Nginx (${PORT443_OWNER})."
    log_warn "Проксируйте ваш существующий веб-сервер на http://127.0.0.1:${APP_PORT} для домена ${DOMAIN_NAME}."
    if [ "$ASSUME_YES" = "1" ] || ! ask_yes_no "  Всё равно продолжить попытку настройки через Nginx? [y/N]: " "N"; then
      set_env_key "$ENV_FILE" "BIND_HOST" "127.0.0.1"
      set_env_key "$ENV_FILE" "TRUST_PROXY" "1"
      "${COMPOSE[@]}" up -d
      DOMAIN_NAME=""
    fi
  fi
fi

if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ] && [ "$HTTPS_ALREADY" != "1" ]; then
  if ! command -v apt-get >/dev/null 2>&1; then
    log_warn "Автонастройка Nginx/Certbot поддерживается на Ubuntu/Debian (apt)."
    DOMAIN_NAME=""
  fi
fi

if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ] && [ "$HTTPS_ALREADY" != "1" ]; then
  if [ -z "$CERT_EMAIL" ] && [ "$ASSUME_YES" != "1" ]; then
    prompt_input "  Email для уведомлений Let's Encrypt (Enter — без email): " CERT_EMAIL ""
    if [ "$CERT_EMAIL" = "-" ]; then
      CERT_EMAIL=""
    fi
  fi
  if [ -n "$CERT_EMAIL" ] && ! is_valid_email "$CERT_EMAIL"; then
    log_warn "Email «${CERT_EMAIL}» некорректен — сертификат будет запрошен без email."
    CERT_EMAIL=""
  fi

  SERVER_PUBLIC_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || true)"
  DOMAIN_IPS=""
  if command -v getent >/dev/null 2>&1; then
    DOMAIN_IPS="$(getent ahostsv4 "$DOMAIN_NAME" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  fi
  if [ -n "$SERVER_PUBLIC_IP" ] && [ -n "$DOMAIN_IPS" ]; then
    if ! printf '%s' "$DOMAIN_IPS" | grep -qw "$SERVER_PUBLIC_IP"; then
      log_warn "DNS-запись ${DOMAIN_NAME} указывает на [${DOMAIN_IPS% }], а IP сервера — ${SERVER_PUBLIC_IP}."
      if [ "$ASSUME_YES" != "1" ] && ! ask_yes_no "  Продолжить выпуск сертификата? [Y/n]: " "Y"; then
        DOMAIN_NAME=""
      fi
    fi
  elif [ -z "$DOMAIN_IPS" ]; then
    log_warn "Домен ${DOMAIN_NAME} пока не разрешается через DNS. Продолжаем — Certbot выполнит проверку."
  fi
fi

if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ] && [ "$HTTPS_ALREADY" != "1" ]; then
  if ! command -v nginx >/dev/null 2>&1 || ! command -v certbot >/dev/null 2>&1; then
    echo "  Устанавливаю Nginx и Certbot..."
    apt_update || true
    if ! apt_install nginx certbot python3-certbot-nginx; then
      log_err "Не удалось установить пакеты nginx / certbot / python3-certbot-nginx."
      log_err "Приложение уже запущено; повторите установку через пару минут."
      HTTPS_FAILED=1
      FAILED_DOMAIN="$DOMAIN_NAME"
      DOMAIN_NAME=""
    fi
  fi
fi

if [ -n "$DOMAIN_NAME" ] && [ "$SKIP_SSL" != "1" ] && [ "$HTTPS_ALREADY" != "1" ]; then
  if command -v systemctl >/dev/null 2>&1; then
    "${SUDO[@]}" systemctl enable --now nginx >/dev/null 2>&1 || true
  fi

  NGINX_IPV6_LISTEN=""
  if [ -s /proc/net/if_inet6 ]; then
    NGINX_IPV6_LISTEN="    listen [::]:80;"
  fi

  "${SUDO[@]}" mkdir -p "$NGINX_SITES_AVAILABLE_DIR" "$NGINX_SITES_ENABLED_DIR"
  "${SUDO[@]}" tee "$NGINX_CONF" >/dev/null <<EOF
server {
    listen 80;
${NGINX_IPV6_LISTEN}
    server_name ${DOMAIN_NAME};

    server_tokens off;
    client_max_body_size 8M;
    client_body_timeout 15s;
    client_header_timeout 15s;
    send_timeout 30s;

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$http_host;
        proxy_set_header X-Forwarded-Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
        proxy_cache_bypass \$http_upgrade;
    }
}
EOF

  "${SUDO[@]}" ln -sf "$NGINX_CONF" "$NGINX_LINK"

  if ! "${SUDO[@]}" nginx -t; then
    log_err "Ошибка в конфигурации Nginx (${NGINX_CONF}). Откатываю симлинк, чтобы не затронуть другие сайты."
    "${SUDO[@]}" rm -f "$NGINX_LINK" || true
    exit 1
  fi
  if command -v systemctl >/dev/null 2>&1; then
    "${SUDO[@]}" systemctl reload nginx || "${SUDO[@]}" systemctl reload-or-restart nginx
  else
    "${SUDO[@]}" nginx -s reload
  fi

  # Закрываем внутренний порт снаружи: трафик идёт только через 443 порт Nginx
  set_env_key "$ENV_FILE" "BIND_HOST" "127.0.0.1"
  set_env_key "$ENV_FILE" "TRUST_PROXY" "1"
  "${COMPOSE[@]}" up -d
  if ! wait_for_health 60; then
    log_err "Контейнер не ответил после переключения на 127.0.0.1:${APP_PORT}."
    "${COMPOSE[@]}" logs --tail=80 || true
    exit 1
  fi

  if command -v ufw >/dev/null 2>&1 && "${SUDO[@]}" ufw status 2>/dev/null | grep -q "Status: active"; then
    "${SUDO[@]}" ufw allow 'Nginx Full' >/dev/null 2>&1 || true
    log_ok "В UFW разрешён профиль Nginx Full (80/443)."
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && "${SUDO[@]}" firewall-cmd --state >/dev/null 2>&1; then
    "${SUDO[@]}" firewall-cmd --permanent --add-service=http >/dev/null 2>&1 || true
    "${SUDO[@]}" firewall-cmd --permanent --add-service=https >/dev/null 2>&1 || true
    "${SUDO[@]}" firewall-cmd --reload >/dev/null 2>&1 || true
    log_ok "В firewalld открыты порты 80/443."
  fi

  echo "  Запрашиваю SSL-сертификат Let's Encrypt для ${DOMAIN_NAME}..."
  CERTBOT_ARGS=(--nginx -d "$DOMAIN_NAME" --non-interactive --agree-tos --redirect)
  if [ -n "$CERT_EMAIL" ]; then
    CERTBOT_ARGS+=(-m "$CERT_EMAIL")
  else
    CERTBOT_ARGS+=(--register-unsafely-without-email)
  fi

  CERT_OK=0
  for attempt in 1 2; do
    if "${SUDO[@]}" certbot "${CERTBOT_ARGS[@]}"; then
      CERT_OK=1
      break
    fi
    if [ "$attempt" -lt 2 ]; then
      log_warn "Первая попытка выпуска сертификата не удалась. Повтор через 10 сек..."
      sleep 10
    fi
  done

  if [ "$CERT_OK" = "1" ]; then
    FINAL_URL="https://${DOMAIN_NAME}"
    log_ok "HTTPS на порту 443 успешно настроен для ${FINAL_URL}!"
    if curl -fsS --max-time 10 --resolve "${DOMAIN_NAME}:443:127.0.0.1" \
      "https://${DOMAIN_NAME}/api/health" >/dev/null 2>&1; then
      log_ok "Локальная проверка SNI + HTTPS через 443 порт пройдена."
    fi
  else
    FINAL_URL="http://${DOMAIN_NAME}"
    log_warn "Конфиг Nginx создан, но выпустить SSL-сертификат пока не удалось."
    log_warn "Проверьте DNS A-запись для ${DOMAIN_NAME} и выполните: sudo certbot --nginx -d ${DOMAIN_NAME}"
  fi
fi

if [ "$HTTPS_ALREADY" = "1" ]; then
  FINAL_URL="https://${DOMAIN_NAME}"
  if [ "$(read_env_value "$ENV_FILE" BIND_HOST)" != "127.0.0.1" ] || [ "$(read_env_value "$ENV_FILE" TRUST_PROXY)" != "1" ]; then
    set_env_key "$ENV_FILE" "BIND_HOST" "127.0.0.1"
    set_env_key "$ENV_FILE" "TRUST_PROXY" "1"
    "${COMPOSE[@]}" up -d
    wait_for_health 60 || true
  fi
fi

if [ -z "$FINAL_URL" ]; then
  if [ -n "$EXISTING_DOMAIN" ]; then
    if [ "$EXISTING_CERT" = "1" ]; then
      FINAL_URL="https://${EXISTING_DOMAIN}"
    else
      FINAL_URL="http://${EXISTING_DOMAIN}"
    fi
  else
    SERVER_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")"
    FINAL_URL="http://${SERVER_IP}:${APP_PORT}"
  fi
fi
echo ""

# ------------------------------------------------------------------------------
# Шаг 7. Опциональное ежедневное резервное копирование
# ------------------------------------------------------------------------------
log_step "[7/7] Резервное копирование..."
CRON_FILE="/etc/cron.d/beta-schedule-backup"
WANT_BACKUP=0
if [ "$SETUP_AUTOBACKUP" = "1" ]; then
  WANT_BACKUP=1
elif [ "$SETUP_AUTOBACKUP" = "0" ] || [ "$ASSUME_YES" = "1" ]; then
  WANT_BACKUP=0
elif [ -f "$CRON_FILE" ]; then
  log_ok "Автоматическое резервное копирование уже настроено (${CRON_FILE})."
elif ask_yes_no "  ${YELLOW}Настроить автоматическое ночное резервное копирование базы (в 03:30)? [Y/n]: ${NC}" "Y"; then
  WANT_BACKUP=1
fi

if [ "$WANT_BACKUP" = "1" ] && [ -d /etc/cron.d ]; then
  BACKUP_DIR="${INSTALL_DIR}/backups"
  mkdir -p "$BACKUP_DIR"
  "${SUDO[@]}" tee "$CRON_FILE" >/dev/null <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
30 3 * * * root bash "${INSTALL_DIR}/backup.sh" "${INSTALL_DIR}" "${BACKUP_DIR}/schedule-\$(date +\%Y-\%m-\%d).tgz" >/dev/null 2>&1 && find "${BACKUP_DIR}" -name 'schedule-*.tgz' -mtime +14 -delete
EOF
  "${SUDO[@]}" chmod 644 "$CRON_FILE"
  log_ok "Ежедневный бэкап включён (хранятся последние 14 дней в ${BACKUP_DIR})."
elif [ "$WANT_BACKUP" = "0" ] && [ ! -f "$CRON_FILE" ]; then
  echo "  Автобэкап пропущен (ручной бэкап в любой момент: bash ${INSTALL_DIR}/backup.sh)."
fi

# ------------------------------------------------------------------------------
# Итоговая сводка
# ------------------------------------------------------------------------------
echo ""
log_info "================================================================="
if [ "$HTTPS_FAILED" = "1" ]; then
  log_info "${BOLD}✓ Сервис запущен, но HTTPS ещё не завершён.${NC}"
elif [[ "$FINAL_URL" == https://* ]]; then
  log_info "${BOLD}✓ Установка успешно завершена (HTTPS на 443 порту)!${NC}"
else
  log_info "${BOLD}✓ Установка завершена — Доска расписания запущена!${NC}"
fi
echo ""
echo -e "  Адрес сервиса:      ${BOLD}${CYAN}${FINAL_URL}${NC}"
echo -e "  Внутренний порт:    ${BOLD}${APP_PORT}${NC} (BIND_HOST=$(read_env_value "$ENV_FILE" BIND_HOST))"
echo -e "  Папка проекта:      ${BOLD}${INSTALL_DIR}${NC}"
echo -e "  База данных SQLite: ${BOLD}${INSTALL_DIR}/data/schedule.sqlite${NC}"
echo -e "  Логин админа:       ${BOLD}${FINAL_ADMIN_LOGIN:-admin}${NC}"
if [ "$GENERATED_ADMIN_PASS" = "1" ]; then
  echo -e "  Пароль админа:      ${BOLD}${YELLOW}${FINAL_ADMIN_PASS}${NC}  (сохраните его! Также записан в ${ENV_FILE})"
fi
echo -e "  Журнал установки:   ${BOLD}${INSTALL_LOG_FILE}${NC}"
echo ""
echo "  Управление сервисом:"
echo -e "    • Просмотр логов:   ${YELLOW}cd ${INSTALL_DIR} && ${COMPOSE[*]} logs -f${NC}"
echo -e "    • Перезапуск:       ${YELLOW}cd ${INSTALL_DIR} && ${COMPOSE[*]} restart${NC}"
echo -e "    • Обновление:       ${YELLOW}bash ${INSTALL_DIR}/update.sh${NC}"
echo -e "    • Резервная копия:  ${YELLOW}bash ${INSTALL_DIR}/backup.sh${NC}"
echo ""
if [[ "$FINAL_URL" == http://* ]]; then
  if [ "$HTTPS_FAILED" = "1" ] && [ -n "$FAILED_DOMAIN" ]; then
    retry_cmd="bash ${INSTALL_DIR}/install.sh --domain ${FAILED_DOMAIN}"
    if [ -n "$CERT_EMAIL" ]; then
      printf -v retry_email_q '%q' "$CERT_EMAIL"
      retry_cmd+=" --email ${retry_email_q}"
    fi
    echo -e "  Повторить настройку SSL: ${YELLOW}${retry_cmd}${NC}"
  elif [ -z "$DOMAIN_NAME" ] && [ -z "$EXISTING_DOMAIN" ]; then
    echo -e "  Подключить домен на 443 порт позже: ${YELLOW}bash ${INSTALL_DIR}/install.sh --domain schedule.example.org${NC}"
  fi
fi
log_info "================================================================="

if [ "$HTTPS_FAILED" = "1" ]; then
  exit 1
fi
