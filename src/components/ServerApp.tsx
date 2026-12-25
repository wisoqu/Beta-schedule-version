import React, { useCallback, useEffect, useRef, useState } from "react";
import { UserCircle2 } from "lucide-react";
import App from "../App.tsx";
import { AccountModal, type UserProfile } from "./AccountModal.tsx";
import { ScheduleStoreProvider } from "../store/scheduleStore.tsx";
import { createInitialState } from "../data/seed.ts";
import type { ScheduleState } from "../types.ts";

// Cookies can be blocked in an embedded preview. Keep the session token only
// in this tab and send it explicitly; it never enters localStorage or a URL.
const TOKEN_KEY = "schedule.session";
let memoryToken = "";
function setToken(value: string) {
  memoryToken = value;
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* Storage may be disabled. */
  }
}
function token() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || memoryToken;
  } catch {
    return memoryToken;
  }
}
function apiFetch(url: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  const current = token();
  if (current) headers.set("Authorization", `Bearer ${current}`);
  return fetch(url, { ...options, headers });
}

type EventItem = { id: number; created: string; actor: string; message: string };

export function ServerApp() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [seenEvent, setSeenEvent] = useState(0);
  const [checking, setChecking] = useState(true);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [initial, setInitial] = useState<{ state: ScheduleState; version: number } | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [showEvents, setShowEvents] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [remoteWarning, setRemoteWarning] = useState(false);
  const version = useRef(0);
  const latest = useRef<ScheduleState | null>(null);
  const saving = useRef(false);
  const blocked = useRef(false);

  const login = profile?.login ?? null;
  const role = profile?.role ?? "editor";

  const refreshEvents = useCallback(() => {
    apiFetch("/api/events")
      .then((r) => (r.ok ? r.json() : []))
      .then(setEvents)
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/state");
    if (!r.ok) {
      throw new Error(
        r.status === 401
          ? "Сессия не сохранилась. Войдите ещё раз или откройте приложение в отдельной вкладке."
          : "Не удалось загрузить расписание. Проверьте соединение.",
      );
    }
    const data = await r.json();
    let state: ScheduleState = data.state ?? createInitialState();
    version.current = data.version;
    latest.current = null;
    if (!data.state) {
      const result = await apiFetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state, version: 0 }),
      });
      if (result.status === 409) {
        const current = await apiFetch("/api/state");
        if (!current.ok) throw new Error("Не удалось открыть расписание. Попробуйте ещё раз.");
        const shared = await current.json();
        state = shared.state;
        version.current = shared.version;
      } else if (!result.ok) {
        setInitial(null);
        throw new Error("Не удалось создать расписание. Попробуйте ещё раз.");
      } else {
        version.current = (await result.json()).version;
      }
    }
    setInitial({ state, version: version.current });
    refreshEvents();
  }, [refreshEvents]);

  useEffect(() => {
    apiFetch("/api/session")
      .then(async (r) => {
        if (r.ok) {
          const u = (await r.json()) as UserProfile;
          setProfile(u);
          await load();
        }
      })
      .catch(() => setError("Сервер недоступен. Проверьте подключение и обновите страницу."))
      .finally(() => setChecking(false));
  }, [load]);

  useEffect(() => {
    if (!login) return;
    try {
      setSeenEvent(Number(localStorage.getItem(`schedule.events.seen.${login}`)) || 0);
    } catch {
      setSeenEvent(0);
    }
  }, [login]);

  useEffect(() => {
    if (!login || !showEvents || !events.length) return;
    const latestId = events[0]!.id;
    setSeenEvent(latestId);
    try {
      localStorage.setItem(`schedule.events.seen.${login}`, String(latestId));
    } catch {
      /* optional */
    }
  }, [login, showEvents, events]);

  const save = useCallback(
    async (state: ScheduleState) => {
      latest.current = state;
      if (saving.current || blocked.current) return;
      saving.current = true;
      setSyncing(true);
      try {
        while (latest.current) {
          const snapshot = latest.current;
          latest.current = null;
          const r = await apiFetch("/api/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version: version.current, state: snapshot }),
          });
          if (!r.ok) {
            const body = await r.json().catch(() => ({}));
            latest.current = latest.current ?? snapshot;
            throw new Error(body.error || "Нет связи с сервером. Данные не сохранены.");
          }
          version.current = (await r.json()).version;
          setSyncError("");
          refreshEvents();
        }
      } catch (e) {
        blocked.current = true;
        setSyncError(e instanceof Error ? e.message : "Ошибка сохранения");
      } finally {
        saving.current = false;
        setSyncing(false);
      }
    },
    [refreshEvents],
  );

  const reloadRemote = useCallback(async () => {
    if (
      !window.confirm(
        "Загрузить актуальную версию расписания с сервера? Несохранённые локальные изменения будут потеряны.",
      )
    ) {
      return;
    }
    try {
      const r = await apiFetch("/api/state");
      if (!r.ok) throw new Error("Не удалось загрузить версию с сервера.");
      const data = await r.json();
      if (!data.state) throw new Error("На сервере ещё нет сохранённого расписания.");
      blocked.current = false;
      latest.current = null;
      saving.current = false;
      version.current = data.version;
      setSyncError("");
      setRemoteWarning(false);
      setInitial({ state: data.state, version: data.version });
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : "Не удалось загрузить версию с сервера.");
    }
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (saving.current || blocked.current || latest.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (!initial) return;
    const timer = window.setInterval(async () => {
      refreshEvents();
      if (saving.current || blocked.current || latest.current) return;
      const checkedVersion = version.current;
      try {
        const r = await apiFetch("/api/state");
        if (!r.ok) return;
        const data = await r.json();
        if (
          data.state &&
          data.version !== checkedVersion &&
          version.current === checkedVersion &&
          !saving.current &&
          !latest.current &&
          !blocked.current
        ) {
          if (document.querySelector('[role="dialog"]')) {
            setRemoteWarning(true);
            return;
          }
          version.current = data.version;
          setRemoteWarning(false);
          setInitial({ state: data.state, version: data.version });
        }
      } catch {
        /* Следующая проверка повторит запрос. */
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [initial, refreshEvents]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const r = await apiFetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ login: name, password }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setToken(data.token);
      setProfile({
        login: data.login,
        role: data.role,
        displayName: data.displayName || "",
        position: data.position || "",
        bio: data.bio || "",
        avatar: data.avatar || "",
      });
      setPassword("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка входа");
    }
  };

  if (checking) return <div className="p-8">Подключаемся к расписанию…</div>;

  if (!profile || !initial) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-100 p-4">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg sm:p-9">
          <div
            className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-700 text-xl font-bold text-white"
            aria-hidden="true"
          >
            Р
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Расписание школы</h1>
          <p className="mb-6 mt-2 text-base text-slate-600">
            Войдите, чтобы посмотреть или составить расписание.
          </p>
          <form onSubmit={submit} className="grid gap-4">
            <label className="grid gap-1.5 font-medium text-slate-800">
              Логин
              <input
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none focus:border-sky-700 focus:ring-2 focus:ring-sky-200"
                autoComplete="username"
              />
            </label>
            <label className="grid gap-1.5 font-medium text-slate-800">
              Пароль
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none focus:border-sky-700 focus:ring-2 focus:ring-sky-200"
                autoComplete="current-password"
              />
            </label>
            {error ? (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {error}
              </p>
            ) : null}
            <button className="mt-1 rounded-lg bg-sky-700 px-4 py-3 text-base font-bold text-white hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-300">
              Войти
            </button>
          </form>
        </section>
      </main>
    );
  }

  const displayLabel = profile.displayName ? `${profile.displayName}` : profile.login;

  return (
    <div className="application-shell flex h-dvh flex-col overflow-hidden">
      <div className="screen-only flex flex-wrap items-center justify-end gap-2.5 border-b border-sky-100 bg-sky-50/90 px-3 py-1 text-xs text-sky-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
        <button
          type="button"
          onClick={() => {
            setShowEvents(!showEvents);
            refreshEvents();
          }}
          className="rounded-md border border-sky-200 bg-white px-2.5 py-0.5 font-semibold hover:bg-sky-100/60 dark:border-zinc-700 dark:bg-zinc-800"
        >
          Изменения ({events.filter((e) => e.id > seenEvent).length} новых)
        </button>

        <span
          role="status"
          className={`font-semibold ${syncError ? "text-red-700" : "text-emerald-800 dark:text-emerald-400"}`}
        >
          {syncError ? "Не сохранено" : syncing ? "Сохраняем…" : "Сохранено"}
        </span>

        <button
          type="button"
          onClick={() => setShowAccount(true)}
          aria-label="Учётная запись"
          className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-2.5 py-0.5 font-semibold text-zinc-900 hover:bg-sky-100/60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
        >
          {profile.avatar ? (
            <img src={profile.avatar} alt="" className="h-4 w-4 rounded-full object-cover" />
          ) : (
            <UserCircle2 size={14} className="text-sky-700 dark:text-sky-400" />
          )}
          <span>{displayLabel}</span>
          {profile.position ? (
            <span className="hidden text-[11px] font-normal text-zinc-500 sm:inline">
              · {profile.position}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          disabled={syncing || Boolean(syncError)}
          title={
            syncing || syncError
              ? "Дождитесь сохранения или сохраните резервную копию"
              : "Выйти"
          }
          onClick={async () => {
            await apiFetch("/api/logout", { method: "POST" });
            setToken("");
            window.location.reload();
          }}
          className="font-semibold underline disabled:opacity-40"
        >
          Выйти
        </button>
      </div>

      {remoteWarning && !syncError ? (
        <div
          role="status"
          className="screen-only bg-amber-100 px-4 py-2 text-xs text-amber-950"
        >
          Другой сотрудник изменил расписание. Открытая форма сохранена; после её закрытия данные обновятся. Если сохранить форму, может понадобиться разрешить конфликт.
        </div>
      ) : null}

      {syncError ? (
        <div role="alert" className="screen-only bg-red-100 p-3 text-xs text-red-900">
          <b>Изменения не сохранены.</b> {syncError} Экспортируйте JSON через меню «Экспорт», затем обновите страницу.{" "}
          <button
            className="font-bold underline"
            onClick={() => {
              blocked.current = false;
              if (latest.current) void save(latest.current);
            }}
          >
            Повторить сохранение
          </button>{" "}
          <button className="font-bold underline" onClick={() => void reloadRemote()}>
            Загрузить версию с сервера
          </button>
        </div>
      ) : null}

      {showEvents ? (
        <section className="screen-only max-h-56 overflow-auto border-b bg-white p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-2 text-sm font-bold">Последние изменения</h2>
          {events.length === 0 ? (
            <p className="text-zinc-500">Изменений пока нет.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {events.map((event) => (
                <li key={event.id} className="py-1.5">
                  {event.message}{" "}
                  <span className="text-zinc-500">
                    — {event.actor}, {new Date(event.created).toLocaleString("ru-RU")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {showAccount ? (
        <AccountModal
          profile={profile}
          admin={role === "admin"}
          apiFetch={apiFetch}
          onProfileUpdated={(next) => setProfile(next)}
          onClose={() => setShowAccount(false)}
        />
      ) : null}

      <ScheduleStoreProvider initialState={initial.state} onChange={save}>
        <App apiFetch={apiFetch} />
      </ScheduleStoreProvider>
    </div>
  );
}
