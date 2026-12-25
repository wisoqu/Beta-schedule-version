import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { validateSchedule } from '../shared/validate.mjs';
import { CURRENT_SCHEMA_VERSION, migrateScheduleState } from '../shared/migrate.mjs';
import { buildClassIcs } from '../shared/ics.mjs';

const LISTEN_HOST = process.env.LISTEN_HOST?.trim() || '0.0.0.0';
const dir = process.env.DATA_DIR
  ? path.resolve(process.cwd(), process.env.DATA_DIR)
  : path.join(process.cwd(), 'data');
mkdirSync(dir, { recursive: true });

const dbFile = process.env.SQLITE_DB_PATH
  ? path.resolve(process.cwd(), process.env.SQLITE_DB_PATH)
  : path.join(dir, 'schedule.sqlite');
mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new DatabaseSync(dbFile);
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    login TEXT UNIQUE NOT NULL,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'editor'
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS schedule (
    id INTEGER PRIMARY KEY CHECK(id=1),
    version INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created TEXT NOT NULL,
    actor TEXT NOT NULL,
    message TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS class_feeds (
    class_id TEXT PRIMARY KEY,
    token TEXT UNIQUE NOT NULL,
    created TEXT NOT NULL
  );
`);

const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
if (!userCols.has('role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'editor'");
  db.exec("UPDATE users SET role='admin' WHERE id=(SELECT MIN(id) FROM users)");
}
if (!userCols.has('display_name')) {
  db.exec("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
}
if (!userCols.has('position')) {
  db.exec("ALTER TABLE users ADD COLUMN position TEXT NOT NULL DEFAULT ''");
}
if (!userCols.has('bio')) {
  db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
}
if (!userCols.has('avatar')) {
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''");
}

function resolveTrustProxy() {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw || /^(false|0|no|off)$/i.test(raw)) return false;
  if (/^(true|1|yes|on)$/i.test(raw)) return 1;
  const hops = Number.parseInt(raw, 10);
  if (Number.isFinite(hops) && hops >= 0) return hops;
  return raw;
}

function passwordHash(password, salt) {
  return scryptSync(password, salt, 64).toString('hex');
}

/** Сравнение хэшей без исключений при повреждённой записи в базе. */
function hashEqual(aHex, bHex) {
  try {
    const a = Buffer.from(String(aHex || ''), 'hex');
    const b = Buffer.from(String(bHex || ''), 'hex');
    return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function addUser(login, password, role = 'editor') {
  if (
    typeof login !== 'string' ||
    !login.trim() ||
    login.length > 150 ||
    typeof password !== 'string' ||
    password.length > 1024 ||
    password.length < 10
  ) {
    throw new Error('Укажите логин и пароль не короче 10 символов');
  }
  const salt = randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(login,salt,hash,role) VALUES(?,?,?,?)').run(
    login.trim(),
    salt,
    passwordHash(password, salt),
    role,
  );
}

function issueClassFeedToken(classId, rotate = false) {
  const existing = db.prepare('SELECT token FROM class_feeds WHERE class_id=?').get(classId);
  if (existing && !rotate) return existing.token;
  const token = randomBytes(24).toString('base64url');
  db.prepare(
    'INSERT INTO class_feeds(class_id,token,created) VALUES(?,?,?) ON CONFLICT(class_id) DO UPDATE SET token=excluded.token,created=excluded.created',
  ).run(classId, token, new Date().toISOString());
  return token;
}

if (process.argv[2] === 'add-user') {
  try {
    addUser(process.env.USER_LOGIN, process.env.USER_PASSWORD);
    console.log('Пользователь создан');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
  db.close();
} else if (process.argv[2] === 'reset-admin') {
  try {
    const login = (process.env.ADMIN_LOGIN || '').trim();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!login || password.length < 10) {
      throw new Error('Укажите ADMIN_LOGIN и ADMIN_PASSWORD (не короче 10 символов)');
    }
    const existing = db.prepare('SELECT id FROM users WHERE login=?').get(login);
    const salt = randomBytes(16).toString('hex');
    if (existing) {
      db.prepare("UPDATE users SET salt=?, hash=?, role='admin' WHERE id=?").run(
        salt,
        passwordHash(password, salt),
        existing.id,
      );
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(existing.id);
      console.log(`Пароль администратора «${login}» обновлён.`);
    } else {
      addUser(login, password, 'admin');
      console.log(`Создан администратор «${login}».`);
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
  db.close();
} else {
  const count = db.prepare('SELECT count(*) AS n FROM users').get().n;
  if (!count) {
    try {
      addUser(process.env.ADMIN_LOGIN, process.env.ADMIN_PASSWORD, 'admin');
      console.log('Создан первый пользователь');
    } catch (e) {
      console.error(
        'Первый запуск: задайте ADMIN_LOGIN и ADMIN_PASSWORD (не менее 10 символов).',
        e.message,
      );
      process.exit(1);
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', resolveTrustProxy());

  // Базовые защитные заголовки
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '5mb' }));
  // Битый JSON — понятный ответ вместо HTML-страницы Express по умолчанию
  app.use((err, _req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Некорректный JSON в теле запроса.' });
    }
    next(err);
  });

  // Публичные healthcheck-эндпоинты (для Docker HEALTHCHECK, install.sh и update.sh)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString() });
  });

  app.get('/api/health/db', (_req, res) => {
    try {
      const check = db.prepare('SELECT 1 AS ok').get();
      const row = db.prepare('SELECT version FROM schedule WHERE id=1').get();
      res.json({
        status: check?.ok === 1 ? 'healthy' : 'degraded',
        schedule_version: row?.version ?? 0,
        schema_version: CURRENT_SCHEMA_VERSION,
      });
    } catch (e) {
      res.status(503).json({ status: 'unhealthy', error: String(e?.message || e) });
    }
  });

  // Публичная ICS-подписка по защищённому токену класса (для Interactive Calendar, Google, Apple, Яндекс)
  app.get('/ics/:token', (req, res) => {
    const raw = String(req.params.token || '').replace(/\.ics$/i, '');
    if (!raw || raw.length > 128) return res.sendStatus(404);
    const feed = db.prepare('SELECT class_id FROM class_feeds WHERE token=?').get(raw);
    if (!feed) return res.status(404).type('text/plain').send('Календарная ссылка не найдена или отозвана.');
    const row = db.prepare('SELECT data FROM schedule WHERE id=1').get();
    if (!row) return res.status(404).type('text/plain').send('Расписание ещё не создано.');
    const state = JSON.parse(row.data);
    const classGroup = state.classGroups?.find((c) => c.id === feed.class_id);
    if (!classGroup) return res.status(404).type('text/plain').send('Класс не найден.');
    const ics = buildClassIcs(state, classGroup.id);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(ics);
  });

  const attempts = new Map();
  const digest = (token) => createHash('sha256').update(token).digest('hex');

  const cleanupTimer = setInterval(() => {
    try {
      const now = Date.now();
      db.prepare('DELETE FROM sessions WHERE expires < ?').run(now);
      for (const [k, v] of attempts.entries()) {
        if (v.until <= now) attempts.delete(k);
      }
    } catch {
      // ignore background cleanup errors
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref();

  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
      try {
        const originHost = new URL(req.headers.origin).host;
        const expectedHost = (req.get('x-forwarded-host') || req.headers.host || '').split(',')[0].trim();
        if (originHost !== expectedHost) {
          return res.status(403).json({ error: 'Недопустимый источник запроса' });
        }
      } catch {
        return res.sendStatus(403);
      }
    }
    next();
  });

  app.post('/api/login', (req, res) => {
    if (
      typeof req.body?.login !== 'string' ||
      req.body.login.length > 150 ||
      typeof req.body?.password !== 'string' ||
      req.body.password.length > 1024
    ) {
      return res.status(400).json({ error: 'Некорректный логин или пароль' });
    }
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${ip}|${req.body.login.trim().toLowerCase()}`;
    const now = Date.now();
    const record = attempts.get(key);
    if (record && record.until > now && record.count >= 10) {
      return res.status(429).json({ error: 'Слишком много попыток. Попробуйте позже.' });
    }
    const user = db.prepare('SELECT * FROM users WHERE login=?').get(req.body.login.trim());
    const hash = passwordHash(
      String(req.body?.password || ''),
      user?.salt || '00000000000000000000000000000000',
    );
    if (!user || !hashEqual(hash, user.hash)) {
      const r = record && record.until > now ? record : { count: 0, until: now + 15 * 60 * 1000 };
      r.count++;
      attempts.set(key, r);
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    attempts.delete(key);
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(now);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), user.id, now + 7 * 86400000);
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure ? '; Secure' : ''}`,
    );
    res.json({
      login: user.login,
      role: user.role,
      displayName: user.display_name || '',
      position: user.position || '',
      bio: user.bio || '',
      avatar: user.avatar || '',
      token,
    });
  });

  app.use('/api', (req, res, next) => {
    const token =
      req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ||
      (req.headers.cookie || '')
        .split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith('session='))
        ?.slice(8);
    const user =
      token &&
      db
        .prepare(
          'SELECT users.login, users.role, users.id, users.display_name, users.position, users.bio, users.avatar, sessions.expires AS session_expires FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires>?',
        )
        .get(digest(token), Date.now());
    if (!user) return res.status(401).json({ error: 'Необходим вход' });
    // Скользящее продление: активную сессию не дергаем записью на каждый запрос,
    // а продлеваем на полные 7 суток, только когда до истечения остался день.
    const nowMs = Date.now();
    if (Number(user.session_expires) - nowMs < 86400000) {
      db.prepare('UPDATE sessions SET expires=? WHERE token_hash=?').run(
        nowMs + 7 * 86400000,
        digest(token),
      );
    }
    req.login = user.login;
    req.role = user.role;
    req.userId = user.id;
    req.userProfile = {
      login: user.login,
      role: user.role,
      displayName: user.display_name || '',
      position: user.position || '',
      bio: user.bio || '',
      avatar: user.avatar || '',
    };
    req.token = token;
    next();
  });

  app.get('/api/session', (req, res) => res.json(req.userProfile));

  app.get('/api/profile', (req, res) => res.json(req.userProfile));

  app.put('/api/profile', (req, res) => {
    const { displayName, position, bio, avatar, newLogin, currentPassword } = req.body || {};
    if (
      (displayName !== undefined && (typeof displayName !== 'string' || displayName.length > 150)) ||
      (position !== undefined && (typeof position !== 'string' || position.length > 150)) ||
      (bio !== undefined && (typeof bio !== 'string' || bio.length > 600)) ||
      (avatar !== undefined &&
        (typeof avatar !== 'string' ||
          avatar.length > 350000 ||
          (avatar !== '' && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar))))
    ) {
      return res.status(400).json({ error: 'Некорректные данные профиля.' });
    }

    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    if (!u) return res.sendStatus(404);

    let updatedLogin = u.login;
    if (typeof newLogin === 'string' && newLogin.trim() && newLogin.trim() !== u.login) {
      const cleanLogin = newLogin.trim();
      if (cleanLogin.length < 3 || cleanLogin.length > 150) {
        return res.status(400).json({ error: 'Логин должен содержать от 3 до 150 символов.' });
      }
      const pwd = String(currentPassword || '');
      if (!pwd || pwd.length > 1024 || !hashEqual(passwordHash(pwd, u.salt), u.hash)) {
        return res.status(400).json({ error: 'Для смены логина укажите верный текущий пароль.' });
      }
      const conflict = db.prepare('SELECT id FROM users WHERE login=? AND id<>?').get(cleanLogin, req.userId);
      if (conflict) {
        return res.status(400).json({ error: 'Такой логин уже занят.' });
      }
      updatedLogin = cleanLogin;
    }

    const nextDisplay = displayName !== undefined ? displayName.trim() : u.display_name || '';
    const nextPosition = position !== undefined ? position.trim() : u.position || '';
    const nextBio = bio !== undefined ? bio.trim() : u.bio || '';
    const nextAvatar = avatar !== undefined ? avatar : u.avatar || '';

    db.prepare(
      'UPDATE users SET login=?, display_name=?, position=?, bio=?, avatar=? WHERE id=?',
    ).run(updatedLogin, nextDisplay, nextPosition, nextBio, nextAvatar, req.userId);

    res.json({
      login: updatedLogin,
      role: u.role,
      displayName: nextDisplay,
      position: nextPosition,
      bio: nextBio,
      avatar: nextAvatar,
    });
  });

  app.get('/api/users', (req, res) => {
    if (req.role !== 'admin') return res.sendStatus(403);
    res.json(
      db.prepare('SELECT id,login,role,display_name AS displayName,position FROM users ORDER BY login').all(),
    );
  });

  app.post('/api/users', (req, res) => {
    if (req.role !== 'admin') return res.sendStatus(403);
    try {
      const role = req.body?.role === 'admin' ? 'admin' : 'editor';
      addUser(req.body?.login, req.body?.password, role);
      res.status(201).json({ ok: true });
    } catch (e) {
      res.status(400).json({
        error: String(e.message).includes('UNIQUE') ? 'Такой логин уже существует.' : e.message,
      });
    }
  });

  app.delete('/api/users/:id', (req, res) => {
    if (req.role !== 'admin') return res.sendStatus(403);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(400);
    if (id === req.userId) {
      return res.status(400).json({ error: 'Нельзя удалить свою учётную запись.' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      const result = db.prepare('DELETE FROM users WHERE id=?').run(id);
      db.exec('COMMIT');
      res.status(result.changes ? 200 : 404).json({ ok: !!result.changes });
    } catch {
      db.exec('ROLLBACK');
      res.sendStatus(500);
    }
  });

  app.post('/api/password', (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
    const current = String(req.body?.current || '');
    const next = req.body?.password;
    if (current.length > 1024 || typeof next !== 'string' || next.length < 10 || next.length > 1024) {
      return res.status(400).json({ error: 'Новый пароль должен содержать не менее 10 символов.' });
    }
    if (!hashEqual(passwordHash(current, u.salt), u.hash)) {
      return res.status(400).json({ error: 'Неверный текущий пароль.' });
    }
    const salt = randomBytes(16).toString('hex');
    db.prepare('UPDATE users SET salt=?,hash=? WHERE id=?').run(salt, passwordHash(next, salt), req.userId);
    db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.userId, digest(req.token));
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(req.token));
    res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  // Управление ссылками ICS-подписки по классам (для подключения к Interactive Calendar и др.)
  app.get('/api/feeds', (req, res) => {
    const rows = db.prepare('SELECT class_id, token FROM class_feeds').all();
    const proto = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http';
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost').split(',')[0].trim();
    const feeds = {};
    for (const r of rows) {
      feeds[r.class_id] = {
        token: r.token,
        path: `/ics/${r.token}.ics`,
        url: `${proto}://${host}/ics/${r.token}.ics`,
      };
    }
    res.json({ feeds });
  });

  app.post('/api/feeds/:classId', (req, res) => {
    const classId = String(req.params.classId || '').trim();
    if (!classId || classId.length > 150) return res.sendStatus(400);
    const rotate = Boolean(req.body?.rotate);
    const token = issueClassFeedToken(classId, rotate);
    const proto = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http';
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost').split(',')[0].trim();
    res.json({
      classId,
      token,
      path: `/ics/${token}.ics`,
      url: `${proto}://${host}/ics/${token}.ics`,
    });
  });

  app.delete('/api/feeds/:classId', (req, res) => {
    const classId = String(req.params.classId || '').trim();
    db.prepare('DELETE FROM class_feeds WHERE class_id=?').run(classId);
    res.json({ ok: true });
  });

  app.get('/api/state', (_req, res) => {
    const row = db.prepare('SELECT version,data FROM schedule WHERE id=1').get();
    res.json(
      row
        ? { version: row.version, state: migrateScheduleState(JSON.parse(row.data)) }
        : { version: 0, state: null },
    );
  });

  app.put('/api/state', (req, res) => {
    const { version } = req.body || {};
    const state = migrateScheduleState(req.body?.state);
    const invalid = validateSchedule(state);
    if (!Number.isSafeInteger(version) || version < 0 || invalid) {
      return res.status(400).json({ error: invalid || 'Некорректная версия расписания' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const current = db.prepare('SELECT version,data FROM schedule WHERE id=1').get();
      if ((current?.version || 0) !== version) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'Расписание изменено другим пользователем. Сохраните резервную копию и обновите страницу.',
        });
      }
      const old = current ? JSON.parse(current.data) : null;
      db.prepare(
        'INSERT INTO schedule(id,version,data) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,data=excluded.data',
      ).run(version + 1, JSON.stringify(state));

      // Очистим ICS-токены удалённых классов
      const validClassIds = new Set(state.classGroups.map((c) => c.id));
      for (const feed of db.prepare('SELECT class_id FROM class_feeds').all()) {
        if (!validClassIds.has(feed.class_id)) {
          db.prepare('DELETE FROM class_feeds WHERE class_id=?').run(feed.class_id);
        }
      }

      if (old) {
        const before = new Map(old.lessons.map((l) => [l.id, l]));
        const classes = new Map(state.classGroups.map((c) => [c.id, c.name]));
        const subjects = new Map(state.subjects.map((s) => [s.id, s.name]));
        const slots = new Map(state.slots.map((s) => [s.id, s]));
        const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        const describe = (l) =>
          `${classes.get(l.classGroupId) || 'Класс'} · ${subjects.get(l.subjectId) || 'Урок'} · ${days[l.day] || ''} ${slots.get(l.slotId)?.start || ''}`;
        const messages = [];
        for (const lesson of state.lessons) {
          const previous = before.get(lesson.id);
          if (!previous) {
            messages.push(`Добавлен урок: ${describe(lesson)}`);
          } else if (JSON.stringify(previous) !== JSON.stringify(lesson)) {
            const oldDates = previous.cancelledDates || [];
            const newDates = lesson.cancelledDates || [];
            const added = newDates.filter((d) => !oldDates.includes(d));
            const restored = oldDates.filter((d) => !newDates.includes(d));
            const dates = [
              ...new Set([
                ...Object.keys(previous.overrides || {}),
                ...Object.keys(lesson.overrides || {}),
              ]),
            ].filter(
              (d) => JSON.stringify(previous.overrides?.[d]) !== JSON.stringify(lesson.overrides?.[d]),
            );
            if (added.length) messages.push(`Отменён урок: ${describe(lesson)} · ${added.join(', ')}`);
            if (restored.length) messages.push(`Восстановлен урок: ${describe(lesson)} · ${restored.join(', ')}`);
            for (const date of dates) {
              const o = lesson.overrides?.[date];
              const teacher = state.teachers.find((t) => t.id === o?.teacherId)?.fullName;
              const room = state.classrooms.find((r) => r.id === o?.classroomId)?.name;
              messages.push(
                `${o ? 'Разовая замена' : 'Отменена разовая замена'}: ${describe(lesson)} · ${date}${teacher ? ` · ${teacher}` : ''}${room ? ` · каб. ${room}` : ''}`,
              );
            }
            if (!added.length && !restored.length && !dates.length) {
              messages.push(`Изменён урок: ${describe(lesson)}`);
            }
          }
          before.delete(lesson.id);
        }
        for (const l of before.values()) messages.push(`Удалён урок: ${describe(l)}`);
        const changedDirectories = [
          ['classGroups', 'классы'],
          ['teachers', 'педагоги'],
          ['classrooms', 'кабинеты'],
          ['subjects', 'предметы'],
        ]
          .filter(([key]) => JSON.stringify(old[key]) !== JSON.stringify(state[key]))
          .map(([, label]) => label);
        if (changedDirectories.length) {
          messages.push(`Обновлены справочники: ${changedDirectories.join(', ')}`);
        }
        if (
          JSON.stringify(old.meta) !== JSON.stringify(state.meta) ||
          JSON.stringify(old.slots) !== JSON.stringify(state.slots) ||
          old.schoolDays !== state.schoolDays
        ) {
          messages.push('Изменены настройки организации или времени уроков');
        }
        const insert = db.prepare('INSERT INTO events(created,actor,message) VALUES(?,?,?)');
        const actorName = req.userProfile?.displayName
          ? `${req.userProfile.displayName} (${req.login})`
          : req.login;
        for (const message of messages.slice(0, 100)) {
          insert.run(new Date().toISOString(), actorName, message);
        }
      }
      db.exec('COMMIT');
      res.json({ version: version + 1 });
    } catch (e) {
      db.exec('ROLLBACK');
      console.error(e);
      res.status(500).json({ error: 'Не удалось сохранить данные' });
    }
  });

  app.get('/api/events', (_req, res) =>
    res.json(db.prepare('SELECT id,created,actor,message FROM events ORDER BY id DESC LIMIT 100').all()),
  );

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Не найдено' }));

  const distIndex = path.resolve('dist/index.html');
  if (existsSync(distIndex)) {
    app.use(
      express.static('dist', {
        setHeaders(res, filePath) {
          if (filePath.includes('assets')) {
            // Хэшированные имена файлов сборки: можно кэшировать надолго.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('/{*path}', (_req, res) => res.sendFile(distIndex));
  }

  const port = Number(process.env.PORT || (process.argv[2] === 'preview' ? 4173 : 3000));
  const httpServer = app.listen(port, LISTEN_HOST, () => {
    console.log(`Сервер запущен на порту ${port} (${LISTEN_HOST})`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
