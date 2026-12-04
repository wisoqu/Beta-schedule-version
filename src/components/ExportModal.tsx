import { validateSchedule } from "../../shared/validate.mjs";
import React, { useRef, useState } from "react";
import { CalendarDays, Copy, Download, RotateCcw, Upload } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { buildClassIcs, downloadTextFile } from "../lib/ics.ts";
import type { ScheduleState } from "../types.ts";

interface ExportModalProps {
  state: ScheduleState;
  onPrint: () => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ state, onPrint, onClose }) => {
  const { t, pushToast } = useUI();
  const { replaceState, resetToDemo } = useScheduleStore();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [classId, setClassId] = useState(state.classGroups[0]?.id ?? "");
  const [confirmReset, setConfirmReset] = useState(false);

  const classGroup = state.classGroups.find((c) => c.id === classId);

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
      if (!window.confirm("Импорт заменит всё текущее расписание и справочники для всех пользователей. Продолжить?")) return;
      replaceState(parsed);
      pushToast(t("toast.imported"), "success");
      onClose();
    } catch (error) {
      pushToast(error instanceof Error ? `Ошибка импорта: ${error.message}` : t("toast.importError"), "error");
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
              onClick={handleExportIcs}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-700 dark:bg-white dark:text-zinc-900"
            >
              <Download size={14} />
              ICS
            </button>
            <button
              type="button"
              onClick={handleCopyIcs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Copy size={14} />
              {t("export.copy")}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-zinc-900">
          <p className="font-semibold">Начать расписание с чистого листа</p>
          <p className="mt-1 text-sm">Удалить все уроки, сохранив классы, педагогов, кабинеты и предметы. Сначала сохраните резервную копию, если она нужна.</p>
          <button type="button" className="mt-3 rounded-lg border border-amber-500 bg-white px-4 py-2 text-sm font-semibold" onClick={() => {
            if (window.confirm("Удалить все уроки расписания? Справочники останутся. Изменение увидят все пользователи.")) {
              replaceState({ ...state, lessons: [], acknowledged: [] });
              pushToast("Уроки удалены. Теперь можно составить расписание заново.", "success");
              onClose();
            }
          }}>Очистить все уроки</button>
          <button type="button" className="ml-2 mt-3 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-800" onClick={() => {
            if (window.confirm("Удалить все классы, педагогов и уроки? Кабинеты, предметы и время звонков сохранятся. Изменение увидят все пользователи.")) {
              replaceState({ ...state, lessons: [], classGroups: [], teachers: [], acknowledged: [] });
              pushToast("Рабочее пространство очищено. Добавьте ваши классы и педагогов.", "success");
              onClose();
            }
          }}>Удалить уроки, классы и педагогов</button>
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
