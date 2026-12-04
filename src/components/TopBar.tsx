import React from "react";
import {
  AlertTriangle,
  CalendarRange,
  Download,
  Languages,
  Moon,
  Printer,
  Redo2,
  Settings2,
  Sun,
  Undo2,
  Users,
} from "lucide-react";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import type { ScheduleState } from "../types.ts";

export type ViewMode = "board" | "week";

interface TopBarProps {
  state: ScheduleState;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  day: number;
  onDayChange: (day: number) => void;
  shiftId: string;
  onShiftChange: (shiftId: string) => void;
  filterTeacherId: string;
  onFilterTeacherChange: (id: string) => void;
  filterClassroomId: string;
  onFilterClassroomChange: (id: string) => void;
  conflictCount: number;
  conflictsOpen: boolean;
  onToggleConflicts: () => void;
  onOpenDictionaries: () => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
}

const DAY_CODES = ["mon", "tue", "wed", "thu", "fri", "sat"] as const;

export const TopBar: React.FC<TopBarProps> = ({
  state,
  view,
  onViewChange,
  day,
  onDayChange,
  shiftId,
  onShiftChange,
  filterTeacherId,
  onFilterTeacherChange,
  filterClassroomId,
  onFilterClassroomChange,
  conflictCount,
  conflictsOpen,
  onToggleConflicts,
  onOpenDictionaries,
  onOpenSettings,
  onOpenExport,
  onPrint,
}) => {
  const { t, theme, setTheme, lang, setLang } = useUI();
  const [mobileActions, setMobileActions] = React.useState(false);
  const [mobileFilters, setMobileFilters] = React.useState(false);
  const { undo, redo, canUndo, canRedo } = useScheduleStore();
  const days = Math.max(5, Math.min(6, state.schoolDays));

  const buttonClass =
    "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-sm font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300 dark:hover:text-zinc-100";

  return (
    <header className="screen-only z-30 border-b border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <div className="mr-1 flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-sm font-black text-white dark:bg-white dark:text-zinc-900">
            Р
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold leading-tight">
              {state.meta.schoolName || t("app.title")}
            </p>
            <p className="truncate text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">
              {t("app.title")} · {state.meta.academicYear} · {t("app.subtitle")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => onViewChange("board")}
            className={`rounded-md px-2.5 py-2 text-sm font-semibold transition ${
              view === "board"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100"
                : "text-zinc-500"
            }`}
          >
            {t("view.board")}
          </button>
          <button
            type="button"
            onClick={() => onViewChange("week")}
            className={`rounded-md px-2.5 py-2 text-sm font-semibold transition ${
              view === "week"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100"
                : "text-zinc-500"
            }`}
          >
            {t("view.week")}
          </button>
        </div>

        <button type="button" aria-expanded={mobileActions} onClick={() => setMobileActions(!mobileActions)} className="ml-auto rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold sm:hidden dark:bg-zinc-800">{mobileActions ? "Скрыть действия" : "Действия"}</button>
        <div className={`${mobileActions ? "flex" : "hidden"} w-full flex-wrap items-center gap-1.5 sm:ml-auto sm:flex sm:w-auto`}>
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className={buttonClass}
            title={t("action.undo")}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className={buttonClass}
            title={t("action.redo")}
          >
            <Redo2 size={14} />
          </button>
          <button type="button" onClick={onOpenDictionaries} className={buttonClass}>
            <Users size={14} />
            <span className="inline">{t("action.dictionaries")}</span>
          </button>
          <button type="button" onClick={onOpenSettings} className={buttonClass}>
            <Settings2 size={14} />
            <span className="inline">{t("action.boardSettings")}</span>
          </button>
          <button type="button" onClick={onOpenExport} className={buttonClass}>
            <Download size={14} />
            <span className="inline">{t("action.export")}</span>
          </button>
          <button type="button" onClick={onPrint} className={buttonClass}>
            <Printer size={14} />
            <span className="inline">{t("action.print")}</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className={buttonClass}
            title={t("action.theme")}
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            type="button"
            onClick={() => setLang(lang === "ru" ? "en" : "ru")}
            className={buttonClass}
            title={t("action.language")}
          >
            <Languages size={14} />
            <span className="uppercase">{lang}</span>
          </button>
        </div>
      </div>

      {/* Дни, смены и фильтры */}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-3 py-2 dark:border-zinc-800">
        <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
          {Array.from({ length: days }).map((_, index) => (
            <button
              key={index}
              type="button"
              onClick={() => onDayChange(index)}
              className={`rounded-md px-2.5 py-2 text-sm font-semibold transition ${
                day === index
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {t(`day.short.${DAY_CODES[index] ?? "mon"}` as Parameters<typeof t>[0])}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
          {state.shifts
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((shift) => (
              <button
                key={shift.id}
                type="button"
                onClick={() => onShiftChange(shift.id)}
                className={`rounded-md px-2.5 py-2 text-sm font-semibold transition ${
                  shiftId === shift.id
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                {shift.name}
              </button>
            ))}
        </div>

        {view === "board" ? <button type="button" aria-expanded={mobileFilters} onClick={()=>setMobileFilters(!mobileFilters)} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm sm:hidden">{mobileFilters ? "Скрыть фильтры" : "Фильтры"}</button> : null}
        {view === "board" ? (
          <div className={`${mobileFilters ? "flex" : "hidden"} flex-wrap items-center gap-1.5 sm:flex`}>
            <select
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-800/60"
              value={filterTeacherId}
              onChange={(event) => onFilterTeacherChange(event.target.value)}
            >
              <option value="">{t("board.filterTeacher")}: {t("board.filterAll")}</option>
              {state.teachers.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.fullName}
                </option>
              ))}
            </select>
            <select
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-800/60"
              value={filterClassroomId}
              onChange={(event) => onFilterClassroomChange(event.target.value)}
            >
              <option value="">{t("board.filterRoom")}: {t("board.filterAll")}</option>
              {state.classrooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onToggleConflicts}
          aria-pressed={conflictsOpen}
          title={t("conflicts.title")}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
            conflictCount > 0
              ? "bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-950/60 dark:text-red-200"
              : "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200"
          }`}
        >
          {conflictCount > 0 ? <AlertTriangle size={14} /> : <CalendarRange size={14} />}
          {conflictCount > 0
            ? `${conflictCount} ${t("conflicts.count")}`
            : t("conflicts.empty")}
        </button>
      </div>
    </header>
  );
};
