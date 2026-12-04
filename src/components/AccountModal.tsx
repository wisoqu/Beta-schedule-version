import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, KeyRound, Shield, Trash2, UserCheck, Users } from "lucide-react";
import { Modal } from "./Modal.tsx";

export interface UserProfile {
  login: string;
  role: string;
  displayName?: string;
  position?: string;
  bio?: string;
  avatar?: string;
}

type Account = {
  id: number;
  login: string;
  role: string;
  displayName?: string;
  position?: string;
};

type ApiFetch = (url: string, options?: RequestInit) => Promise<Response>;

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/25 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл изображения."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Неподдерживаемый формат изображения."));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Не удалось обработать изображение."));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AccountModal({
  profile,
  admin,
  apiFetch,
  onProfileUpdated,
  onClose,
}: {
  profile: UserProfile;
  admin: boolean;
  apiFetch: ApiFetch;
  onProfileUpdated: (next: UserProfile) => void;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<"profile" | "security" | "staff">("profile");

  // Поля собственного профиля
  const [displayName, setDisplayName] = useState(profile.displayName || "");
  const [position, setPosition] = useState(profile.position || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [avatar, setAvatar] = useState(profile.avatar || "");
  const [editLogin, setEditLogin] = useState(profile.login);
  const [loginConfirmPassword, setLoginConfirmPassword] = useState("");

  // Смена пароля
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");

  // Управление сотрудниками (только admin)
  const [users, setUsers] = useState<Account[]>([]);
  const [newLogin, setNewLogin] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!admin) return;
    const r = await apiFetch("/api/users");
    if (r.ok) setUsers(await r.json());
    else setError("Не удалось загрузить список сотрудников.");
  }, [admin, apiFetch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const sendPost = async (url: string, body: object) => {
    const r = await apiFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Не удалось выполнить действие.");
    return data;
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const payload: Record<string, unknown> = {
        displayName,
        position,
        bio,
        avatar,
      };
      if (editLogin.trim() !== profile.login) {
        payload.newLogin = editLogin.trim();
        payload.currentPassword = loginConfirmPassword;
      }
      const r = await apiFetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Не удалось сохранить профиль.");
      onProfileUpdated(data as UserProfile);
      setLoginConfirmPassword("");
      setMessage("Профиль успешно сохранён.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка сохранения профиля.");
    }
  };

  const initials = (displayName || profile.login || "П").trim().slice(0, 2).toUpperCase();

  return (
    <Modal
      title="Личный профиль и учётная запись"
      subtitle={`${displayName ? `${displayName} (${profile.login})` : `Вы вошли как ${profile.login}`} · ${
        admin ? "Администратор" : "Редактор расписания"
      }`}
      onClose={onClose}
      width="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Навигация по вкладкам профиля */}
        <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => {
              setTab("profile");
              setError("");
              setMessage("");
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === "profile"
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
            }`}
          >
            <UserCheck size={14} /> Мой профиль
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("security");
              setError("");
              setMessage("");
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === "security"
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
            }`}
          >
            <KeyRound size={14} /> Пароль и безопасность
          </button>
          {admin ? (
            <button
              type="button"
              onClick={() => {
                setTab("staff");
                setError("");
                setMessage("");
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === "staff"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              <Users size={14} /> Сотрудники ({users.length})
            </button>
          ) : null}
        </div>

        {/* Вкладка 1: Редактирование собственного профиля */}
        {tab === "profile" ? (
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-zinc-300 bg-sky-700 text-lg font-extrabold text-white dark:border-zinc-700">
                {avatar ? (
                  <img src={avatar} alt="Аватар профиля" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">{initials}</div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Фотография профиля
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const dataUrl = await resizeImageToDataUrl(file);
                        setAvatar(dataUrl);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : "Ошибка загрузки фото");
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <Camera size={13} /> Загрузить фото
                  </button>
                  {avatar ? (
                    <button
                      type="button"
                      onClick={() => setAvatar("")}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      <Trash2 size={13} /> Убрать
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Имя и фамилия (отображается в журнале изменений)
                <input
                  className={inputClass}
                  placeholder="Например: Смирнова Елена Викторовна"
                  value={displayName}
                  maxLength={150}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Должность
                <input
                  className={inputClass}
                  placeholder="Например: Заместитель директора по УВР"
                  value={position}
                  maxLength={150}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-zinc-700 sm:col-span-2 dark:text-zinc-300">
                О себе / контактная заметка
                <textarea
                  rows={2}
                  className={inputClass}
                  placeholder="Кабинет, внутренний телефон или часы приёма…"
                  value={bio}
                  maxLength={600}
                  onChange={(e) => setBio(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Логин для входа
                <input
                  className={inputClass}
                  value={editLogin}
                  required
                  minLength={3}
                  maxLength={150}
                  onChange={(e) => setEditLogin(e.target.value)}
                />
              </label>
              {editLogin.trim() !== profile.login ? (
                <label className="grid gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  Текущий пароль (для подтверждения смены логина)
                  <input
                    type="password"
                    required
                    className={inputClass}
                    value={loginConfirmPassword}
                    onChange={(e) => setLoginConfirmPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                </label>
              ) : (
                <div className="flex items-end pb-2 text-xs text-zinc-500">
                  <Shield size={14} className="mr-1.5 shrink-0 text-sky-600" />
                  Роль: {admin ? "Администратор системы" : "Редактор расписания"}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-sky-700 px-5 py-2 text-sm font-bold text-white hover:bg-sky-800"
              >
                Сохранить профиль
              </button>
            </div>
          </form>
        ) : null}

        {/* Вкладка 2: Смена пароля */}
        {tab === "security" ? (
          <form
            className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-700"
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setMessage("");
              try {
                await sendPost("/api/password", { current, password });
                setCurrent("");
                setPassword("");
                setMessage(
                  "Пароль изменён. Остальные сеансы этой учётной записи завершены.",
                );
              } catch (err) {
                setError(err instanceof Error ? err.message : "Ошибка");
              }
            }}
          >
            <h3 className="mb-3 text-sm font-bold">Изменить свой пароль</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                Текущий пароль
                <input
                  className={inputClass}
                  type="password"
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Новый пароль (минимум 10 символов)
                <input
                  className={inputClass}
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
            </div>
            <button
              type="submit"
              className="mt-3 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900"
            >
              Изменить пароль
            </button>
          </form>
        ) : null}

        {/* Вкладка 3: Сотрудники (для администратора) */}
        {tab === "staff" && admin ? (
          <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
            <h3 className="text-sm font-bold">Сотрудники</h3>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              У каждого сотрудника свой логин и пароль. Каждый сотрудник может самостоятельно заполнить свой профиль и менять расписание.
            </p>
            <ul className="my-3 divide-y divide-zinc-100 dark:divide-zinc-800">
              {users.map((u) => (
                <li
                  key={u.id}
                  className="flex items-center justify-between gap-2 py-2 text-sm"
                >
                  <div>
                    <span className="font-semibold">
                      {u.displayName ? `${u.displayName} (${u.login})` : u.login}
                    </span>
                    <span className="ml-1.5 text-xs text-zinc-500">
                      {u.role === "admin" ? "· администратор" : "· редактор"}
                      {u.position ? ` · ${u.position}` : ""}
                    </span>
                  </div>
                  {u.login !== profile.login ? (
                    <button
                      type="button"
                      className="rounded border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Удалить пользователя «${u.login}» и завершить его сеансы?`,
                          )
                        )
                          return;
                        const r = await apiFetch(`/api/users/${u.id}`, { method: "DELETE" });
                        if (r.ok) {
                          setMessage("Пользователь удалён.");
                          await refresh();
                        } else setError("Не удалось удалить пользователя.");
                      }}
                    >
                      Удалить
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                setMessage("");
                try {
                  await sendPost("/api/users", { login: newLogin, password: newPassword });
                  setNewLogin("");
                  setNewPassword("");
                  setMessage("Пользователь добавлен.");
                  await refresh();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Ошибка");
                }
              }}
              className="grid gap-3 border-t border-zinc-100 pt-3 sm:grid-cols-2 dark:border-zinc-800"
            >
              <label className="grid gap-1 text-xs font-semibold">
                Логин сотрудника
                <input
                  className={inputClass}
                  value={newLogin}
                  onChange={(e) => setNewLogin(e.target.value)}
                  required
                  maxLength={150}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Пароль сотрудника
                <input
                  className={inputClass}
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </label>
              <button
                className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800 sm:col-span-2"
                type="submit"
              >
                Добавить сотрудника
              </button>
            </form>
          </section>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        ) : null}
        {message ? (
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            {message}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
