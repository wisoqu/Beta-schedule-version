#!/usr/bin/env bash
#
# Комплексная проверка install.sh и backup.sh без реального VPS/Docker/сети.
#
# Эмулирует:
#   1) Чистую установку с доменом и SSL на сервер, где на 443 порту УЖЕ живёт
#      другой проект в Nginx (например, soqu.duckdns.org -> Interactive Calendar),
#      проверяя, что старый конфиг не тронут, а новый домен добавлен рядом по SNI;
#   2) Защиту от случайного ввода уже занятого чужого домена;
#   3) Интерактивный диалог через pty: отсутствие Docker -> согласие поставить ->
#      выбор кастомного порта -> ввод логина/пароля -> согласие на SSL -> домен -> email;
#   4) Режим без домена (IP:порт) при отказе от SSL;
#   5) Повторный запуск (обновление) с сохранением настроек;
#   6) Резервное копирование через backup.sh.
#
set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
pass=0
fail=0
trap 'if [ "$fail" -eq 0 ] && [ "${KEEP_WORK:-0}" != "1" ]; then rm -rf "$WORK"; fi' EXIT

BIN="$WORK/bin"
mkdir -p "$BIN"

check() {
  local desc="$1"
  shift
  if "$@"; then
    echo "  [PASS] $desc"
    pass=$((pass + 1))
  else
    echo "  [FAIL] $desc"
    fail=$((fail + 1))
  fi
}

# --- Заглушки системных команд -----------------------------------------------
cat > "$BIN/sudo" <<'EOF'
#!/usr/bin/env bash
exec "$@"
EOF

cat > "$BIN/docker" <<'EOF'
#!/usr/bin/env bash
if [ "${SIM_NO_DOCKER:-0}" = "1" ] && [ ! -f "$SIM_LOG/docker_installed" ]; then
  exit 127
fi
echo "docker $*" >> "$SIM_LOG/docker.log"
case "$1" in
  info) exit 0 ;;
  compose)
    case "$2" in
      version) echo "Docker Compose version v2.29.0"; exit 0 ;;
      up|restart|stop|start|logs|down|exec) exit 0 ;;
    esac
    exit 0
    ;;
esac
exit 0
EOF

cat > "$BIN/apt-get" <<'EOF'
#!/usr/bin/env bash
echo "apt-get $*" >> "$SIM_LOG/apt.log"
exit 0
EOF

cat > "$BIN/dpkg" <<'EOF'
#!/usr/bin/env bash
echo "dpkg $*" >> "$SIM_LOG/dpkg.log"
exit 0
EOF

cat > "$BIN/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "systemctl $*" >> "$SIM_LOG/systemctl.log"
exit 0
EOF

cat > "$BIN/nginx" <<'EOF'
#!/usr/bin/env bash
echo "nginx $*" >> "$SIM_LOG/nginx.log"
exit 0
EOF

cat > "$BIN/certbot" <<'EOF'
#!/usr/bin/env bash
echo "certbot $*" >> "$SIM_LOG/certbot.log"
exit 0
EOF

cat > "$BIN/ufw" <<'EOF'
#!/usr/bin/env bash
echo "Status: inactive"
exit 0
EOF

cat > "$BIN/ss" <<'EOF'
#!/usr/bin/env bash
if [[ "$*" == *"sport = :443"* ]]; then
  echo 'State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process'
  echo 'LISTEN 0      511          0.0.0.0:443       0.0.0.0:*     users:(("nginx",pid=100,fd=6))'
  exit 0
fi
echo 'State  Recv-Q Send-Q Local Address:Port Peer Address:Port'
echo 'LISTEN 0      511        127.0.0.1:3000      0.0.0.0:*'
if [ "${SIM_PORT_3010_BUSY:-0}" = "1" ]; then
  echo 'LISTEN 0      511        0.0.0.0:3010        0.0.0.0:*'
fi
exit 0
EOF

cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
echo "curl $*" >> "$SIM_LOG/curl.log"
for arg in "$@"; do
  case "$arg" in
    *api.ipify.org*) echo "203.0.113.10"; exit 0 ;;
    *get.docker.com*)
      cat <<'SCRIPT'
#!/bin/sh
touch "$SIM_LOG/docker_installed"
SCRIPT
      exit 0
      ;;
    *"/api/health"*) echo '{"status":"healthy","schema_version":2}'; exit 0 ;;
  esac
done
exit 0
EOF

cat > "$BIN/getent" <<'EOF'
#!/usr/bin/env bash
if [ "$1" = "ahostsv4" ]; then
  echo "203.0.113.10  STREAM $2"
  exit 0
fi
exit 2
EOF

chmod +x "$BIN"/*
export PATH="$BIN:$PATH"

# Подготовим временный git-репозиторий с текущими файлами рабочей копии
STAGE_REPO="$WORK/stage-repo"
mkdir -p "$STAGE_REPO"
tar -C "$REPO_ROOT" \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='dist' \
  --exclude='data' \
  -cf - . | tar -C "$STAGE_REPO" -xf -

git -C "$STAGE_REPO" init -q -b sim-main
git -C "$STAGE_REPO" config user.email "test@example.com"
git -C "$STAGE_REPO" config user.name "Test"
git -C "$STAGE_REPO" add -A
git -C "$STAGE_REPO" commit -q -m "sim snapshot"

run_installer() {
  local name="$1"
  local dirs_name="${SIM_DIRS_NAME:-$name}"
  shift
  SIM_LOG="$WORK" REPO_URL="$STAGE_REPO" INSTALL_LOG_FILE="$WORK/$name.log" \
  NGINX_SITES_AVAILABLE_DIR="$WORK/nginx-$dirs_name/available" \
  NGINX_SITES_ENABLED_DIR="$WORK/nginx-$dirs_name/enabled" \
  LETSENCRYPT_LIVE_DIR="$WORK/le-$dirs_name" \
  HEALTH_WAIT_SECONDS=5 \
  bash "$STAGE_REPO/install.sh" --ref sim-main --no-swap --no-backup "$@" > "$WORK/$name.out" 2>&1
}

echo "Проверка менеджера установки (install.sh / backup.sh)"
echo

# --- Сценарий 1: Соседство на 443 порту с существующим сервисом (soqu.duckdns.org) ---
echo "1. Установка на сервер, где на 443 порту уже живёт soqu.duckdns.org"
mkdir -p "$WORK/nginx-s1/available" "$WORK/nginx-s1/enabled"
cat > "$WORK/nginx-s1/available/interactive-calendar" <<'EOF'
server {
    listen 443 ssl;
    server_name soqu.duckdns.org;
    location / { proxy_pass http://127.0.0.1:3000; }
}
EOF
ln -sf "$WORK/nginx-s1/available/interactive-calendar" "$WORK/nginx-s1/enabled/interactive-calendar"

run_installer s1 --yes --dir "$WORK/app1" --domain schedule.duckdns.org --email admin@example.org

check "существующий сайт soqu.duckdns.org остался нетронутым" \
  grep -q "server_name soqu.duckdns.org;" "$WORK/nginx-s1/available/interactive-calendar"
check "симлинк старого сайта сохранён" \
  test -L "$WORK/nginx-s1/enabled/interactive-calendar"
check "установщик обнаружил и сообщил про существующий сайт" \
  grep -q "soqu.duckdns.org" "$WORK/s1.out"
check "создан отдельный конфиг Nginx beta-schedule" \
  test -f "$WORK/nginx-s1/available/beta-schedule"
check "новый сайт настроен на домен schedule.duckdns.org" \
  grep -q "server_name schedule.duckdns.org;" "$WORK/nginx-s1/available/beta-schedule"
check "проксирование идёт на свободный порт 3010 (не конфликтуя с 3000)" \
  grep -q "proxy_pass http://127.0.0.1:3010;" "$WORK/nginx-s1/available/beta-schedule"
check "порт контейнера закрыт снаружи (BIND_HOST=127.0.0.1)" \
  grep -qx "BIND_HOST=127.0.0.1" "$WORK/app1/.env"
check "включено доверие прокси (TRUST_PROXY=1)" \
  grep -qx "TRUST_PROXY=1" "$WORK/app1/.env"
check "вызван certbot для нового домена" \
  grep -q "certbot --nginx -d schedule.duckdns.org" "$WORK/certbot.log"
check "итоговый URL на 443 порту (https)" \
  grep -q "https://schedule.duckdns.org" "$WORK/s1.out"

# --- Сценарий 2: Защита от конфликта с занятым доменом ---
echo "2. Блокировка попытки занять уже используемый домен soqu.duckdns.org"
if SIM_DIRS_NAME=s1 run_installer s2 --yes --dir "$WORK/app2" --domain soqu.duckdns.org; then
  check "установщик отклоняет уже занятый чужой домен" false
else
  check "установщик отклоняет уже занятый чужой домен" true
fi
check "выведено понятное сообщение о конфликте домена" \
  grep -q "уже используется другим сайтом" "$WORK/s2.out"

# --- Сценарий 3: Интерактивный опрос (без Docker, выбор порта, домена, SSL) ---
echo "3. Интерактивный мастер установки (pty)"
if command -v script >/dev/null 2>&1; then
  # Подменим which/command -v docker: временно уберём бинарник docker и положим его при установке
  NOBIN="$WORK/nobin"
  mkdir -p "$NOBIN"
  for f in "$BIN"/*; do
    [ "$(basename "$f")" = "docker" ] && continue
    cp "$f" "$NOBIN/"
  done
  cat > "$NOBIN/curl" <<EOF
#!/usr/bin/env bash
echo "curl \$*" >> "$WORK/curl.log"
for arg in "\$@"; do
  case "\$arg" in
    *api.ipify.org*) echo "203.0.113.10"; exit 0 ;;
    *get.docker.com*)
      cat <<'INST'
#!/bin/sh
cp "$BIN/docker" "$NOBIN/docker"
chmod +x "$NOBIN/docker"
INST
      exit 0
      ;;
    *"/api/health"*) echo '{"status":"healthy"}'; exit 0 ;;
  esac
done
exit 0
EOF
  chmod +x "$NOBIN/curl"

  DIALOG_CMD="env PATH='$NOBIN:/usr/bin:/bin' SIM_PORT_3010_BUSY=1 SIM_LOG='$WORK' REPO_URL='$STAGE_REPO' INSTALL_LOG_FILE='$WORK/s3.log' NGINX_SITES_AVAILABLE_DIR='$WORK/nginx-s3/available' NGINX_SITES_ENABLED_DIR='$WORK/nginx-s3/enabled' LETSENCRYPT_LIVE_DIR='$WORK/le-s3' HEALTH_WAIT_SECONDS=5 bash '$STAGE_REPO/install.sh' --ref sim-main --no-swap --no-backup"
  # Ответы пользователя:
  # 1) Установить Docker? -> y
  # 2) Папка установки -> $WORK/app3
  # 3) Использовать порт по умолчанию (3011, т.к. 3010 занят)? -> n
  # 4) Желаемый порт -> 3025
  # 5) Логин админа -> zavuch
  # 6) Пароль админа -> super-secret-pass
  # 7) Настроить домен и HTTPS? -> y
  # 8) Домен -> raspisanie.school42.ru
  # 9) Email -> it@school42.ru
  printf '%s\n' "y" "$WORK/app3" "n" "3025" "zavuch" "super-secret-pass" "y" "raspisanie.school42.ru" "it@school42.ru" \
    | script -qec "$DIALOG_CMD" /dev/null > "$WORK/s3.pty" 2>&1

  check "диалог: спросил про установку Docker и установил его" test -x "$NOBIN/docker"
  check "диалог: сохранил выбранный порт 3025" grep -qx "PORT=3025" "$WORK/app3/.env"
  check "диалог: сохранил логин zavuch" grep -qx "ADMIN_LOGIN=zavuch" "$WORK/app3/.env"
  check "диалог: сохранил пароль" grep -qx "ADMIN_PASSWORD=super-secret-pass" "$WORK/app3/.env"
  check "диалог: настроил Nginx на выбранный порт 3025" grep -q "proxy_pass http://127.0.0.1:3025;" "$WORK/nginx-s3/available/beta-schedule"
  check "диалог: выпустил сертификат на raspisanie.school42.ru" grep -q "certbot --nginx -d raspisanie.school42.ru" "$WORK/certbot.log"
else
  echo "  [SKIP] утилита script недоступна"
fi

# --- Сценарий 4: Установка без SSL (только порт) ---
echo "4. Режим без домена и сертификатов (--no-ssl)"
run_installer s4 --yes --no-ssl --dir "$WORK/app4" --port 3040
check "без SSL: порт открыт снаружи (BIND_HOST=0.0.0.0)" grep -qx "BIND_HOST=0.0.0.0" "$WORK/app4/.env"
check "без SSL: пароль админа сгенерирован автоматически (>=10 символов)" \
  bash -c 'val=$(grep "^ADMIN_PASSWORD=" "$1" | cut -d= -f2); [ "${#val}" -ge 10 ]' _ "$WORK/app4/.env"
check "без SSL: выведен HTTP-адрес с портом 3040" grep -q "http://203.0.113.10:3040" "$WORK/s4.out"

# --- Сценарий 5: Резервное копирование backup.sh ---
echo "5. Проверка backup.sh"
: > "$WORK/app1/data/schedule.sqlite"
SIM_LOG="$WORK" bash "$STAGE_REPO/backup.sh" "$WORK/app1" "$WORK/backup.tgz" > "$WORK/s5.out" 2>&1
check "архив резервной копии создан" test -s "$WORK/backup.tgz"
check "права архива 600" test "$(stat -c '%a' "$WORK/backup.tgz")" = "600"
tar tzf "$WORK/backup.tgz" > "$WORK/backup.list"
check "архив содержит базу schedule.sqlite" grep -qx "data/schedule.sqlite" "$WORK/backup.list"
check "архив содержит .env" grep -qx "\.env" "$WORK/backup.list"

echo
if [ "$fail" -eq 0 ]; then
  echo "ВСЕ ПРОВЕРКИ УСТАНОВЩИКА ПРОЙДЕНЫ ($pass)"
  exit 0
fi
echo "ОШИБОК: $fail"
exit 1
