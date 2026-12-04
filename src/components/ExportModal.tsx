import { validateSchedule } from "../../shared/validate.mjs";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Copy, Download, Link2, RefreshCw, RotateCcw, Trash2, Upload } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { buildClassIcs, downloadTextFile } from "../lib/ics.ts";
import type { ScheduleState } from "../types.ts";

type ApiFetch = (url: string, options?: RequestInit) => Promise<Response>;

interface FeedInfo {
  token: string;
  path: string;
  url: string;
}

interface ExportModalProps {
  state: ScheduleState;
  apiFetch?: ApiFetch;
  onPrint: () => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ state, apiFetch, onPrint, onClose }) => {
  const { t, pushToast } = useUI();
  const { replaceState, resetToDemo } = useScheduleStore();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [classId, setClassId] = useState(state.classGroups[0]?.id ?? "");
  const [confirmReset, setConfirmReset] = useState(false);
  const [feeds, setFeeds] = useState<Record<string, FeedInfo>>({});
  const [feedBusy, setFeedBusy] = useState(false);

  const classGroup = state.classGroups.find((c) => c.id === classId);

  const loadFeeds = useCallback(async () => {
    if (!apiFetch) return;
    try {
      const r = await apiFetch("/api/feeds");
      if (r.ok) {
        const data = (await r.json()) as { feeds?: Record<string, FeedInfo> };
        setFeeds(data.feeds ?? {});
      }
    } catch {
      // ignore offline mode
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadFeeds();
  }, [loadFeeds]);

  const handleIssueFeed = async (rotate = false) => {
    if (!apiFetch || !classGroup) return;
    setFeedBusy(true);
    try {
      const r = await apiFetch(`/api/feeds/${encodeURIComponent(classGroup.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rotate }),
      });
      if (!r.ok) throw new Error("Не удалось создать ссылку");
      const info = (await r.json()) as FeedInfo;
      setFeeds((prev) => ({ ...prev, [classGroup.id]: info }));
      pushToast(rotate ? "Ссылка подписки перевыпущена" : "Ссылка подписки создана", "success");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Ошибка", "error");
    } finally {
      setFeedBusy(false);
    }
  };

  const handleRevokeFeed = async () => {
    if (!apiFetch || !classGroup) return;
    if (!window.confirm(`Отозвать ссылку подписки для класса ${classGroup.name}?`)) return;
    setFeedBusy(true);
    try {
      const r = await apiFetch(`/api/feeds/${encodeURIComponent(classGroup.id)}`, { method: "DELETE" });
      if (!r.ok) throw new Error("Не удалось отозвать ссылку");
      setFeeds((prev) => {
        const next = { ...prev };
        delete next[classGroup.id];
        return next;
      });
      pushToast("Ссылка отозвана", "info");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Ошибка", "error");
    } finally {
      setFeedBusy(false);
    }
  };

  const handleExportJson = () => {
    downloadTextFile(
      `schedule-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(state, null, 2),
      "application/json",
    );
    pushToast(t("toast.savedBackup"), "success");
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ScheduleState;
      const invalid = validateSchedule(parsed);
      if (invalid) throw new Error(invalid);
      if (
        !window.confirm(
          "Импорт заменит всё текущее расписание и справочники для всех пользователей. Продолжить?",
        )
      ) {
        return;
      }
      replaceState(parsed);
      pushToast(t("toast.imported"), "success");
      onClose();
    } catch (error) {
      pushToast(
        error instanceof Error ? `Ошибка импорта: ${error.message}` : t("toast.importError"),
        "error",
      );
    }
  };

  const handleExportIcs = () => {
    if (!classGroup) return;
    const ics = buildClassIcs(state, classGroup.id);
    downloadTextFile(`raspisanie-${classGroup.name}.ics`, ics, "text/calendar");
  };

  const handleCopyIcs = async () => {
    if (!classGroup) return;
    const ics = buildClassIcs(state, classGroup.id);
    try {
      await navigator.clipboard.writeText(ics);
      pushToast(t("export.copied"), "success");
    } catch {
      pushToast(t("toast.importError"), "error");
    }
  };

  const currentFeed = classGroup ? feeds[classGroup.id] : undefined;

  return (
    <Modal title={t("export.title")} onClose={onClose} width="max-w-xl">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <Download size={15} />
            {t("export.json")}
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <Upload size={15} />
            {t("export.import")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleImportJson(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={onPrint}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <CalendarDays size={15} />
            {t("export.printAll")}
          </button>
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t("export.printHint")}</p>

        <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-sm font-semibold">{t("export.ics")}</p>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{t("export.icsHint")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
            >
              {state.classGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!classGroup}
              onClick={handleExportIcs}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-40 dark:bg-white dark:text-zinc-900"
            >
              <Download size={14} />
              ICS
            </button>
            <button
              type="button"
              disabled={!classGroup}
              onClick={handleCopyIcs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Copy size={14} />
              {t("export.copy")}
            </button>
          </div>

          {apiFetch && classGroup ? (
            <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300">
                <Link2 size={14} />
                Живая ссылка подписки для класса {classGroup.name} (Interactive Calendar / Google / Apple)
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                По этой HTTPS-ссылке внешний календарь сам подтягивает расписание, отмены и замены.
              </p>
              {currentFeed ? (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      readOnly
                      value={currentFeed.url}
                      className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(currentFeed.url);
                          pushToast("Ссылка скопирована", "success");
                        } catch {
                          pushToast("Выделите и скопируйте ссылку вручную", "info");
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                    >
                      <Copy size={13} />
                      Копировать
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={feedBusy}
                      onClick={() => void handleIssueFeed(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <RefreshCw size={12} />
                      Перевыпустить ссылку
                    </button>
                    <button
                      type="button"
                      disabled={feedBusy}
                      onClick={() => void handleRevokeFeed()}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      <Trash2 size={12} />
                      Отозвать
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={feedBusy}
                  onClick={() => void handleIssueFeed(false)}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
                >
                  <Link2 size={13} />
                  Создать ссылку подписки
                </button>
              )}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-zinc-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-zinc-100">
          <p className="font-semibold">Начать расписание с чистого листа</p>
          <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
            Удалить все уроки, сохранив классы, педагогов, кабинеты и предметы. Сначала сохраните
            резервную копию, если она нужна.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-lg border border-amber-500 bg-white px-4 py-2 text-sm font-semibold text-zinc-900 hover:bg-amber-100"
              onClick={() => {
                if (
                  window.confirm(
                    "Удалить все уроки расписания? Справочники останутся. Изменение увидят все пользователи.",
                  )
                ) {
                  replaceState({ ...state, lessons: [], acknowledged: [] });
                  pushToast("Уроки удалены. Теперь можно составить расписание заново.", "success");
                  onClose();
                }
              }}
            >
              Очистить все уроки
            </button>
            <button
              type="button"
              className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-50"
              onClick={() => {
                if (
                  window.confirm(
                    "Удалить все классы, педагогов и уроки? Кабинеты, предметы и время звонков сохранятся. Изменение увидят все пользователи.",
                  )
                ) {
                  replaceState({
                    ...state,
                    lessons: [],
                    classGroups: [],
                    teachers: [],
                    acknowledged: [],
                  });
                  pushToast(
                    "Рабочее пространство очищено. Добавьте ваши классы и педагогов.",
                    "success",
                  );
                  onClose();
                }
              }}
            >
              Удалить уроки, классы и педагогов
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-900/60 dark:bg-red-950/30">
          <p className="text-sm font-semibold text-red-800 dark:text-red-200">
            {t("export.reset")}
          </p>
          {confirmReset ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="flex-1 text-xs text-red-700 dark:text-red-300">
                {t("export.resetConfirm")}
              </span>
              <button
                type="button"
                onClick={() => {
                  resetToDemo();
                  setConfirmReset(false);
                  pushToast(t("export.resetDone"), "success");
                }}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white"
              >
                {t("action.reset")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-red-300 px-3 py-1.5 text-sm dark:border-red-700"
              >
                {t("action.cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-100 dark:border-red-900 dark:text-red-300"
            >
              <RotateCcw size={14} />
              {t("export.reset")}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
