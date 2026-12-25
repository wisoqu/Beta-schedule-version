import React from "react";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  Pencil,
  Printer,
  Redo2,
  Settings2,
  Sun,
  Undo2,
  Users,
} from "lucide-react";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { ALL_DAYS, getActiveDays } from "../lib/bells.ts";
import { dateForDay, formatWeekRange } from "../lib/dates.ts";
import type { ScheduleState } from "../types.ts";

export type WorkspaceSection = "templates" | "schedule" | "editing";
export type ViewMode = "board" | "week";

interface TopBarProps {
  state: ScheduleState;
  section?: WorkspaceSection;
  onSectionChange?: (section: WorkspaceSection) => void;
  view?: ViewMode;
  onViewChange?: (view: ViewMode) => void;
  day: number;
  onDayChange: (day: number) => void;
  weekOffset?: number;
  onWeekOffsetChange?: (offset: number) => void;
  shiftId: string;
  onShiftChange: (shiftId: string) => void;
  filterTeacherId?: string;
  onFilterTeacherChange?: (id: string) => void;
  filterClassroomId?: string;
  onFilterClassroomChange?: (id: string) => void;
  conflictCount: number;
  conflictsOpen: boolean;
  onToggleConflicts: () => void;
  onOpenDictionaries: () => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
}

const SHORT_MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "мая",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];

function formatDayDateBadge(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3) return iso;
  const [, m, d] = parts;
  return `${d} ${SHORT_MONTHS[(m ?? 1) - 1] ?? ""}`;
}

const SECTIONS: Array<{ id: WorkspaceSection; label: string; icon: React.ReactNode }> = [
  { id: "templates", label: "Шаблоны", icon: <CalendarClock className="h-4 w-4" /> },
  { id: "schedule", label: "Расписание", icon: <CalendarDays className="h-4 w-4" /> },
  { id: "editing", label: "Редактирование", icon: <Pencil className="h-4 w-4" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  state,
  section = "schedule",
  onSectionChange,
  day,
  onDayChange,
  weekOffset = 0,
  onWeekOffsetChange,
  shiftId,
  onShiftChange,
  conflictCount,
  conflictsOpen,
  onToggleConflicts,
  onOpenDictionaries,
  onOpenSettings,
  onOpenExport,
  onPrint,
}) => {
  const { theme, setTheme } = useUI();
  const { undo, redo, canUndo, canRedo } = useScheduleStore();
  const [actionsOpen, setActionsOpen] = React.useState(false);
  const activeDays = React.useMemo(() => getActiveDays(state), [state]);
  const weekRange = React.useMemo(
    () => formatWeekRange(activeDays, weekOffset),
    [activeDays, weekOffset],
  );
  const weekCaption =
    weekOffset === 0
      ? "Текущая неделя"
      : weekOffset === 1
        ? "Следующая неделя"
        : weekOffset === -1
          ? "Предыдущая неделя"
          : weekOffset > 0
            ? `Через ${weekOffset} нед.`
            : `${-weekOffset} нед. назад`;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-950/95">
      <div className="mx-auto max-w-[1680px] px-4 py-2.5 sm:px-6">
        {/* Верхняя строка: название школы и основные действия */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-700 text-sm font-bold text-white shadow-sm">
              Р
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-zinc-900 dark:text-zinc-100">
                {state.meta.schoolName || "Расписание"}
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {state.meta.academicYear}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActionsOpen((prev) => !prev)}
              aria-expanded={actionsOpen}
              aria-label="Действия"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm font-semibold text-zinc-800 shadow-xs hover:bg-zinc-50 lg:hidden dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              {"Действия"}
              <ChevronDown
                className={`h-4 w-4 transition-transform ${actionsOpen ? "rotate-180" : ""}`}
              />
            </button>

            <div
              className={`${
                actionsOpen ? "flex" : "hidden"
              } flex-wrap items-center gap-2 lg:flex`}
            >
            <div className="flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                title={"Отменить (Ctrl+Z)"}
                aria-label="Отменить"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-white hover:text-zinc-900 disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                title={"Повторить (Ctrl+Y)"}
                aria-label="Повторить"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-white hover:text-zinc-900 disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>

            {section !== "editing" ? (
              <button
                type="button"
                onClick={onOpenDictionaries}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm font-semibold text-zinc-800 shadow-xs hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                <Users className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                {"Справочники"}
              </button>
            ) : null}

            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-sky-600/20 transition-all duration-150 hover:bg-sky-700 active:scale-[0.98]"
            >
              <Printer className="h-4 w-4" />
              {"Печать"}
            </button>

            <button
              type="button"
              onClick={onOpenExport}
              title={"Экспорт и импорт"}
              aria-label="Экспорт"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Download className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title={"Настройки доски"}
              aria-label="Настройки"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Settings2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}
              aria-label="Переключить тему"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            </div>
          </div>
        </div>

        {/* Разделы рабочего места: шаблоны звонков / расписание / справочники */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2" aria-label="Разделы">
          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
            {SECTIONS.map((item) => {
              const active = item.id === section;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-section={item.id}
                  aria-pressed={active}
                  onClick={() => onSectionChange?.(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                    active
                      ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Вторая строка: навигация по неделям, дни недели + переключение смены + накладки */}
        {section === "schedule" ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                aria-label="Предыдущая неделя"
                title="Предыдущая неделя"
                onClick={() => onWeekOffsetChange?.(weekOffset - 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="px-1.5 text-center leading-tight">
                <span className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                  {weekCaption}
                </span>
                {weekRange ? (
                  <span className="ml-1.5 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                    {weekRange}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Следующая неделя"
                title="Следующая неделя"
                onClick={() => onWeekOffsetChange?.(weekOffset + 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onWeekOffsetChange?.(0)}
              disabled={weekOffset === 0}
              title="Вернуться к текущей неделе"
              className="inline-flex items-center rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm font-semibold text-zinc-800 shadow-xs hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              {"Сегодня"}
            </button>

          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Дни недели">
            {activeDays.map((d) => {
              const info = ALL_DAYS[d];
              const active = d === day;
              const dateIso = dateForDay(d, weekOffset);
              return (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onDayChange(d)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
                    active
                      ? "bg-slate-900 text-white shadow-sm dark:bg-sky-600"
                      : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <span>{info?.short ?? d}</span>
                  <span
                    className={`text-xs font-normal ${
                      active ? "text-slate-300 dark:text-sky-100" : "text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {formatDayDateBadge(dateIso)}
                  </span>
                </button>
              );
            })}
          </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
              {state.shifts.map((s) => {
                const active = s.id === shiftId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onShiftChange(s.id)}
                    className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                      active
                        ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>

            {conflictCount > 0 ? (
              <button
                type="button"
                title="Накладки"
                onClick={onToggleConflicts}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition ${
                  conflictsOpen
                    ? "border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                    : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300"
                }`}
              >
                <AlertTriangle className="h-4 w-4" />
                {conflictCount} {"накл."}
              </button>
            ) : null}
          </div>
        </div>
        ) : null}
      </div>
    </header>
  );
};
