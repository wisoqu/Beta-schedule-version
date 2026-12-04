import { dateForDay } from "./lib/dates.ts";
import { isCancelled, lessonOnDate } from "./lib/occurrence.ts";
import { activeTemplateForDay } from "./lib/templates.ts";
import React, { useCallback, useMemo, useState } from "react";
import { TopBar, type ViewMode, type WorkspaceSection } from "./components/TopBar.tsx";
import { ScheduleBoard } from "./components/ScheduleBoard.tsx";
import { TemplatesView } from "./components/TemplatesView.tsx";
import { ConflictPanel } from "./components/ConflictPanel.tsx";
import { LessonEditor, type EditorTarget } from "./components/LessonEditor.tsx";
import { DictionariesModal } from "./components/DictionariesModal.tsx";
import { BoardSettingsModal } from "./components/BoardSettingsModal.tsx";
import { ExportModal } from "./components/ExportModal.tsx";
import { ClassWeekModal } from "./components/ClassWeekModal.tsx";
import { PrintBoard } from "./components/PrintBoard.tsx";
import { ToastList } from "./components/ToastList.tsx";
import { useScheduleStore } from "./store/scheduleStore.tsx";
import { useUI } from "./store/ui.tsx";
import { buildContext, detectConflicts, partitionConflicts } from "./lib/conflicts.ts";
import { planMove } from "./lib/moves.ts";

interface AppProps {
  apiFetch?: (url: string, options?: RequestInit) => Promise<Response>;
}

const App: React.FC<AppProps> = ({ apiFetch }) => {
  const { state, dispatch } = useScheduleStore();
  const { t, pushToast } = useUI();

  const [section, setSection] = useState<WorkspaceSection>("schedule");
  const [view, setView] = useState<ViewMode>("board");
  const [day, setDay] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  const [shiftId, setShiftId] = useState(state.shifts[0]?.id ?? "");
  const [filterTeacherId, setFilterTeacherId] = useState("");
  const [filterClassroomId, setFilterClassroomId] = useState("");
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [flashCellKey, setFlashCellKey] = useState<string | null>(null);

  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  const [showDictionaries, setShowDictionaries] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);

  const activeShiftId = state.shifts.some((s) => s.id === shiftId)
    ? shiftId
    : (state.shifts[0]?.id ?? "");

  const conflicts = useMemo(() => {
    const lessons = state.lessons
      .filter((l) => l.day < state.schoolDays && !isCancelled(l, dateForDay(l.day, weekOffset)))
      .map((l) => lessonOnDate(l, dateForDay(l.day, weekOffset)));
    return detectConflicts(buildContext({ ...state, lessons }));
  }, [state, weekOffset]);

  const { active, acknowledged } = useMemo(
    () => partitionConflicts(conflicts, state.acknowledged),
    [conflicts, state.acknowledged],
  );

  const handleMoveLesson = useCallback(
    (lessonId: string, classGroupId: string, slotId: string) => {
      const plan = planMove(state, lessonId, { classGroupId, slotId, day });
      if (!plan.ok) {
        pushToast(
          plan.reason === "merged-occupied"
            ? t("toast.blockedMerged")
            : t("toast.blockedShift"),
          "error",
        );
        return;
      }
      const isSwap = plan.changes.length > (state.lessons.find((l) => l.id === lessonId)?.mergedWithId ? 2 : 1);
      dispatch({ type: "lesson/apply", changes: plan.changes });
      pushToast(isSwap ? t("toast.swapped") : t("toast.moved"), "success");
    },
    [state, day, dispatch, pushToast, t],
  );

  const handleFocusConflict = useCallback(
    (conflict: (typeof active)[number]) => {
      const lesson = state.lessons.find((l) => l.id === conflict.lessonIds[0]);
      if (!lesson) return;
      const classGroup = state.classGroups.find((c) => c.id === lesson.classGroupId);
      if (classGroup) setShiftId(classGroup.shiftId);
      setSection("schedule");
      setView("board");
      setDay(conflict.day);
      setFlashCellKey(`${conflict.day}|${conflict.slotId}|${lesson.classGroupId}`);
      window.setTimeout(() => setFlashCellKey(null), 3200);
    },
    [state.lessons, state.classGroups, active],
  );

  const handlePrint = useCallback(() => window.print(), []);

  const days = Math.max(5, Math.min(6, state.schoolDays));
  const dayTpl = activeTemplateForDay(state, day);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-zinc-100 dark:bg-zinc-950">
      <TopBar
        state={state}
        section={section}
        onSectionChange={setSection}
        view={view}
        onViewChange={setView}
        day={day}
        onDayChange={setDay}
        shiftId={activeShiftId}
        onShiftChange={setShiftId}
        filterTeacherId={filterTeacherId}
        onFilterTeacherChange={setFilterTeacherId}
        filterClassroomId={filterClassroomId}
        onFilterClassroomChange={setFilterClassroomId}
        conflictCount={active.length}
        conflictsOpen={conflictsOpen}
        onToggleConflicts={() => setConflictsOpen((prev) => !prev)}
        onOpenDictionaries={() => setShowDictionaries(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenExport={() => setShowExport(true)}
        onPrint={handlePrint}
      />

      {section === "schedule" ? (
        <div className="screen-only flex flex-wrap items-center gap-2 border-b border-zinc-200/70 bg-zinc-50/90 px-3 py-1.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-1 py-0.5 dark:border-zinc-700 dark:bg-zinc-800">
            <button
              type="button"
              aria-label="Предыдущая неделя"
              onClick={() => setWeekOffset((v) => v - 1)}
              className="rounded px-1.5 py-0.5 font-bold hover:bg-zinc-100 dark:hover:bg-zinc-700"
            >
              ‹
            </button>
            <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-100">
              {dateForDay(0, weekOffset).split("-").reverse().join(".")} —{" "}
              {dateForDay(6, weekOffset).split("-").reverse().join(".")}
            </span>
            <button
              type="button"
              aria-label="Следующая неделя"
              onClick={() => setWeekOffset((v) => v + 1)}
              className="rounded px-1.5 py-0.5 font-bold hover:bg-zinc-100 dark:hover:bg-zinc-700"
            >
              ›
            </button>
            {weekOffset !== 0 ? (
              <button
                type="button"
                onClick={() => setWeekOffset(0)}
                className="ml-1 rounded px-1.5 py-0.5 font-semibold text-sky-700 hover:bg-sky-50 dark:text-sky-400"
              >
                Сегодня
              </button>
            ) : null}
          </div>

          {dayTpl ? (
            <button
              type="button"
              onClick={() => setSection("templates")}
              className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300"
              title="Настроить шаблон звонков этого дня"
            >
              Звонки дня: {dayTpl.name}
            </button>
          ) : null}

          <span className="hidden lg:inline">
            Клик по карточке — редактировать · Перетаскивание — перенос или обмен местами · «Печать» — готовая таблица A4
          </span>
        </div>
      ) : null}

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {section === "templates" ? (
            <TemplatesView
              onGoToSchedule={(targetDay) => {
                if (typeof targetDay === "number") setDay(targetDay);
                setSection("schedule");
                setView("board");
              }}
            />
          ) : section === "editing" ? (
            <DictionariesModal inline initialShiftId={activeShiftId} />
          ) : view === "board" ? (
            <ScheduleBoard
              state={state}
              day={day}
              weekOffset={weekOffset}
              shiftId={activeShiftId}
              conflicts={active}
              filterTeacherId={filterTeacherId}
              filterClassroomId={filterClassroomId}
              flashCellKey={flashCellKey}
              onOpenDictionaries={() => setShowDictionaries(true)}
              onOpenLesson={(lessonId) => setEditorTarget({ lessonId })}
              onCreateLesson={(classGroupId, slotId) =>
                setEditorTarget({ createAt: { classGroupId, slotId, day } })
              }
              onMoveLesson={handleMoveLesson}
            />
          ) : (
            <ClassWeekModal
              state={state}
              weekOffset={weekOffset}
              onClose={() => setView("board")}
              inline
            />
          )}
        </div>

        {section === "schedule" && conflictsOpen ? (
          <div className="screen-only max-h-[45vh] w-full shrink-0 border-t border-zinc-200 lg:max-h-none lg:w-[330px] lg:border-l lg:border-t-0 dark:border-zinc-800">
            <ConflictPanel
              state={state}
              active={active}
              acknowledged={acknowledged}
              onAcknowledge={(key) => dispatch({ type: "ack/toggle", key })}
              onUnacknowledge={(key) => dispatch({ type: "ack/toggle", key })}
              onFocus={handleFocusConflict}
              onClose={() => setConflictsOpen(false)}
            />
          </div>
        ) : null}
      </main>

      {editorTarget ? (
        <LessonEditor
          state={state}
          weekOffset={weekOffset}
          target={editorTarget}
          onClose={() => setEditorTarget(null)}
        />
      ) : null}

      {showDictionaries ? (
        <DictionariesModal
          initialShiftId={activeShiftId}
          onClose={() => setShowDictionaries(false)}
        />
      ) : null}

      {showSettings ? <BoardSettingsModal onClose={() => setShowSettings(false)} /> : null}

      {showExport ? (
        <ExportModal
          state={state}
          apiFetch={apiFetch}
          onPrint={handlePrint}
          onClose={() => setShowExport(false)}
        />
      ) : null}

      <ToastList />

      {/* Печатная версия: вся неделя выбранной смены в альбомной ориентации A4 */}
      <div className="print-only">
        {Array.from({ length: days }).map((_, index) => (
          <PrintBoard
            key={index}
            state={state}
            day={index}
            weekOffset={weekOffset}
            shiftId={activeShiftId}
          />
        ))}
      </div>
    </div>
  );
};

export default App;
