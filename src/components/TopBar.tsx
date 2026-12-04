import React from "react";
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  Download,
  LayoutGrid,
  Moon,
  PencilRuler,
  Printer,
  Redo2,
  Settings2,
  Sun,
  Undo2,
  Users,
} from "lucide-react";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { ALL_DAYS, getActiveDays, getTemplateColorStyle } from "../lib/bells.ts";
import { activeTemplateForDay } from "../lib/templates.ts";
import { dateForDay } from "../lib/dates.ts";
import type { ScheduleState } from "../types.ts";

export type WorkspaceSection = "templates" | "schedule" | "editing";
export type ViewMode = "board" | "week";

interface TopBarProps {
  state: ScheduleState;
  section: WorkspaceSection;
  onSectionChange: (section: WorkspaceSection) => void;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  day: number;
  onDayChange: (day: number) => void;
  weekOffset?: number;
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

export const TopBar: React.FC<TopBarProps> = ({
  state,
  section,
  onSectionChange,
  view,
  onViewChange,
  day,
  onDayChange,
  weekOffset = 0,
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
  const { t, theme, setTheme } = useUI();
  const [mobileActions, setMobileActions] = React.useState(false);
  const [mobileFilters, setMobileFilters] = React.useState(false);
  const { undo, redo, canUndo, canRedo } = useScheduleStore();
  const activeDays = React.useMemo(() => getActiveDays(state), [state]);

  const buttonClass =
    "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-200 dark:hover:bg-zinc-800";

  return (
    <header className="screen-only z-30 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
      {/* Верхний ряд: Название школы + 3 главных блока (Шаблоны / Расписание / Редактирование) + Действия */}
      <div className="flex flex-wrap items-center gap-2.5 px-3 py-2">
        <div className="mr-1 flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-700 text-sm font-black text-white shadow-xs">
            Р
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold leading-tight text-zinc-900 dark:text-zinc-100">
              {state.meta.schoolName || t("app.title")}
            </p>
            <p className="truncate text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">
              {state.meta.academicYear} · 5–11 классы · 1 и 2 смена
            </p>
          </div>
        </div>

        {/* Центральный переключатель 3 больших разделов */}
        <nav
          aria-label="Основные разделы"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100/90 p-1 dark:border-zinc-800 dark:bg-zinc-800/90"
        >
          <button
            type="button"
            onClick={() => onSectionChange("templates")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-extrabold transition ${
              section === "templates"
                ? "bg-white text-sky-800 shadow-xs dark:bg-zinc-900 dark:text-sky-300"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            }`}
          >
            <CalendarClock size={16} />
            {t("workspace.templates")}
          </button>

          <button
            type="button"
            onClick={() => onSectionChange("schedule")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-extrabold transition ${
              section === "schedule"
                ? "bg-white text-sky-800 shadow-xs dark:bg-zinc-900 dark:text-sky-300"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            }`}
          >
            <LayoutGrid size={16} />
            {t("workspace.schedule")}
          </button>

          <button
            type="button"
            onClick={() => onSectionChange("editing")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-extrabold transition ${
              section === "editing"
                ? "bg-white text-sky-800 shadow-xs dark:bg-zinc-900 dark:text-sky-300"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
            }`}
          >
            <PencilRuler size={16} />
            {t("workspace.editing")}
          </button>
        </nav>

        <button
          type="button"
          aria-expanded={mobileActions}
          onClick={() => setMobileActions(!mobileActions)}
          className="ml-auto rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold sm:hidden dark:border-zinc-700 dark:bg-zinc-800"
        >
          {mobileActions ? "Скрыть действия" : "Действия"}
        </button>

        <div
          className={`${
            mobileActions ? "flex" : "hidden"
          } w-full flex-wrap items-center gap-1.5 sm:ml-auto sm:flex sm:w-auto`}
        >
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
            <span>{t("action.dictionaries")}</span>
          </button>
          <button type="button" onClick={onOpenSettings} className={buttonClass}>
            <Settings2 size={14} />
            <span>{t("action.boardSettings")}</span>
          </button>
          <button type="button" onClick={onOpenExport} className={buttonClass}>
            <Download size={14} />
            <span>{t("action.export")}</span>
          </button>
          <button type="button" onClick={onPrint} className={buttonClass}>
            <Printer size={14} />
            <span>{t("action.print")}</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className={buttonClass}
            title={t("action.theme")}
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </div>

      {/* Нижняя панель в разделе «Расписание»: крупные вкладки дней (с датой и цветной меткой шаблона), смены, фильтры */}
      {section === "schedule" ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-3 py-1.5 dark:border-zinc-800">
          {/* Крупные вкладки активных дней недели (Этап 2.1: имя дня + дата + горячие клавиши 1–7 / ← →) */}
          <div
            role="tablist"
            aria-label="Учебные дни недели"
            className="flex flex-wrap items-center gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/90"
          >
            {activeDays.map((dayIdx, tabOrder) => {
              const info = ALL_DAYS[dayIdx] ?? ALL_DAYS[0];
              const isSelected = day === dayIdx;
              const tpl = activeTemplateForDay(state, dayIdx);
              const colorStyle = getTemplateColorStyle(tpl?.color);
              const dateBadge = formatDayDateBadge(dateForDay(dayIdx, weekOffset));
              return (
                <button
                  key={dayIdx}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-day-tab={dayIdx}
                  onClick={() => onDayChange(dayIdx)}
                  className={`group flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-left transition ${
                    isSelected
                      ? "bg-white text-zinc-900 shadow-xs ring-1 ring-sky-500/40 dark:bg-zinc-900 dark:text-zinc-100"
                      : "text-zinc-600 hover:bg-white/60 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-900/50 dark:hover:text-white"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${colorStyle.dot}`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-extrabold tracking-tight">{info.short}</span>
                  <span
                    className={`hidden text-[11px] sm:inline ${
                      isSelected
                        ? "font-semibold text-sky-700 dark:text-sky-300"
                        : "text-zinc-400 dark:text-zinc-500"
                    }`}
                  >
                    {dateBadge}
                  </span>
                  <kbd className="hidden rounded bg-zinc-200/70 px-1 font-mono text-[9px] text-zinc-500 xl:inline dark:bg-zinc-700/70 dark:text-zinc-400">
                    {tabOrder + 1}
                  </kbd>
                </button>
              );
            })}
          </div>

          {/* Смены */}
          <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
            {state.shifts
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((shift) => (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => onShiftChange(shift.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                    shiftId === shift.id
                      ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                      : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  {shift.name}
                </button>
              ))}
          </div>

          {/* Вид: Смена / Неделя класса */}
          <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => onViewChange("board")}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                view === "board"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {t("view.board")}
            </button>
            <button
              type="button"
              onClick={() => onViewChange("week")}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                view === "week"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100"
                  : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {t("view.week")}
            </button>
          </div>

          {view === "board" ? (
            <button
              type="button"
              aria-expanded={mobileFilters}
              onClick={() => setMobileFilters(!mobileFilters)}
              className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-semibold sm:hidden"
            >
              {mobileFilters ? "Скрыть фильтры" : "Фильтры"}
            </button>
          ) : null}

          {view === "board" ? (
            <div
              className={`${mobileFilters ? "flex" : "hidden"} flex-wrap items-center gap-1.5 sm:flex`}
            >
              <select
                className="min-w-[165px] rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800/60"
                value={filterTeacherId}
                onChange={(event) => onFilterTeacherChange(event.target.value)}
              >
                <option value="">
                  {t("board.filterTeacher")}: {t("board.filterAll")}
                </option>
                {state.teachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.fullName}
                  </option>
                ))}
              </select>
              <select
                className="min-w-[140px] rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800/60"
                value={filterClassroomId}
                onChange={(event) => onFilterClassroomChange(event.target.value)}
              >
                <option value="">
                  {t("board.filterRoom")}: {t("board.filterAll")}
                </option>
                {state.classrooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
              {filterTeacherId || filterClassroomId ? (
                <button
                  type="button"
                  onClick={() => {
                    onFilterTeacherChange("");
                    onFilterClassroomChange("");
                  }}
                  className="text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400"
                >
                  Сбросить
                </button>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            onClick={onToggleConflicts}
            aria-pressed={conflictsOpen}
            title={t("conflicts.title")}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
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
      ) : null}
    </header>
  );
};
