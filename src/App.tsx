import { dateForDay, initialCalendarPosition } from "./lib/dates.ts";
import { isCancelled, lessonOnDate } from "./lib/occurrence.ts";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { TopBar, type ViewMode, type WorkspaceSection } from "./components/TopBar.tsx";
import { ScheduleBoard } from "./components/ScheduleBoard.tsx";
import { TemplatesView } from "./components/TemplatesView.tsx";
import { ConflictPanel } from "./components/ConflictPanel.tsx";
import { LessonEditor, type EditorTarget } from "./components/LessonEditor.tsx";
import { DictionariesModal } from "./components/DictionariesModal.tsx";
import { BoardSettingsModal } from "./components/BoardSettingsModal.tsx";
import { ExportModal } from "./components/ExportModal.tsx";
import { ClassWeekModal } from "./components/ClassWeekModal.tsx";
import { PrintDocument } from "./components/PrintBoard.tsx";
import { PrintPreviewModal } from "./components/PrintPreviewModal.tsx";
import { ToastList } from "./components/ToastList.tsx";
import type { PrintOptions } from "./lib/printLayout.ts";
import { useScheduleStore } from "./store/scheduleStore.tsx";
import { getActiveDays } from "./lib/bells.ts";
import { useUI } from "./store/ui.tsx";
import { buildContext, detectConflicts, partitionConflicts } from "./lib/conflicts.ts";
import { planMove } from "./lib/moves.ts";

interface AppProps {
  apiFetch?: (url: string, options?: RequestInit) => Promise<Response>;
}

const App: React.FC<AppProps> = ({ apiFetch }) => {
  const { state, dispatch, undo, redo, canUndo, canRedo } = useScheduleStore();
  const { t, pushToast } = useUI();

  const [section, setSection] = useState<WorkspaceSection>("schedule");
  const [view, setView] = useState<ViewMode>("board");
  // Доска открывается на сегодняшнем дне (в выходные — на ближайшем учебном дне)
  const [initialPosition] = useState(() => initialCalendarPosition(getActiveDays(state)));
  const [day, setDay] = useState(initialPosition.day);
  const [weekOffset, setWeekOffset] = useState(initialPosition.weekOffset);
  const [shiftId, setShiftId] = useState(state.shifts[0]?.id ?? "");
  const [filterTeacherId, setFilterTeacherId] = useState("");
  const [filterClassroomId, setFilterClassroomId] = useState("");
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [flashCellKey, setFlashCellKey] = useState<string | null>(null);

  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null);
  const [showDictionaries, setShowDictionaries] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printOptions, setPrintOptions] = useState<PrintOptions>(() => ({
    period: "week",
    day: initialPosition.day,
    weekOffset: initialPosition.weekOffset,
    shiftFilter: state.shifts[0]?.id ?? "both",
    viewType: "classes",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  }));

  // Отложенный тултип (≥ 400 мс) над плашкой шаблона дня без перекрытия шапок классов (Этап 4)

  const activeDays = useMemo(() => getActiveDays(state), [state]);
  const activeDaySet = useMemo(() => new Set(activeDays), [activeDays]);

  // Если выбранный день стал неактивным (например переключили с 6-дневки на 5-дневку), плавно переводим на первый активный день
  const effectiveDay = activeDaySet.has(day) ? day : (activeDays[0] ?? 0);

  const activeShiftId = state.shifts.some((s) => s.id === shiftId)
    ? shiftId
    : (state.shifts[0]?.id ?? "");

  // Горячие клавиши переключения дней: ← / → и цифры 1–7 вне полей ввода (Этап 2.1)
  const hasModalOpen = Boolean(
    editorTarget || showDictionaries || showSettings || showExport || showPrintPreview,
  );
  useEffect(() => {
    if (section !== "schedule" || hasModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const idx = activeDays.indexOf(effectiveDay);
        if (idx < 0 || activeDays.length <= 1) return;
        event.preventDefault();
        const nextIdx =
          event.key === "ArrowRight"
            ? (idx + 1) % activeDays.length
            : (idx - 1 + activeDays.length) % activeDays.length;
        setDay(activeDays[nextIdx]!);
      } else if (/^[1-7]$/.test(event.key)) {
        const orderIdx = Number(event.key) - 1;
        const targetDay = activeDays[orderIdx];
        if (targetDay !== undefined) {
          event.preventDefault();
          setDay(targetDay);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [section, hasModalOpen, activeDays, effectiveDay]);

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y — отмена и повтор (в полях ввода не перехватываем)
  useEffect(() => {
    if (hasModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = (key === "z" && event.shiftKey) || key === "y";
      if (!isUndo && !isRedo) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      if (isUndo && canUndo) undo();
      if (isRedo && canRedo) redo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasModalOpen, canUndo, canRedo, undo, redo]);

  const handleSwipeDay = useCallback(
    (direction: "prev" | "next") => {
      const idx = activeDays.indexOf(effectiveDay);
      if (idx < 0 || activeDays.length <= 1) return;
      const nextIdx =
        direction === "next"
          ? (idx + 1) % activeDays.length
          : (idx - 1 + activeDays.length) % activeDays.length;
      setDay(activeDays[nextIdx]!);
    },
    [activeDays, effectiveDay],
  );

  const conflicts = useMemo(() => {
    const lessons = state.lessons
      .filter((l) => activeDaySet.has(l.day) && !isCancelled(l, dateForDay(l.day, weekOffset)))
      .map((l) => lessonOnDate(l, dateForDay(l.day, weekOffset)));
    return detectConflicts(buildContext({ ...state, lessons }));
  }, [state, weekOffset, activeDaySet]);

  const { active, acknowledged } = useMemo(
    () => partitionConflicts(conflicts, state.acknowledged),
    [conflicts, state.acknowledged],
  );

  const handleMoveLesson = useCallback(
    (lessonId: string, classGroupId: string, slotId: string) => {
      const plan = planMove(state, lessonId, { classGroupId, slotId, day: effectiveDay });
      if (!plan.ok) {
        pushToast(
          plan.reason === "merged-occupied"
            ? t("toast.blockedMerged")
            : t("toast.blockedShift"),
          "error",
        );
        return;
      }
      const isSwap =
        plan.changes.length >
        (state.lessons.find((l) => l.id === lessonId)?.mergedWithId ? 2 : 1);
      dispatch({ type: "lesson/apply", changes: plan.changes });
      pushToast(isSwap ? t("toast.swapped") : t("toast.moved"), "success");
    },
    [state, effectiveDay, dispatch, pushToast, t],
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
    [state.lessons, state.classGroups],
  );

  const handlePrint = useCallback(() => {
    setPrintOptions((prev) => ({
      ...prev,
      day: effectiveDay,
      weekOffset,
      shiftFilter: prev.shiftFilter === "both" ? "both" : activeShiftId,
    }));
    setShowExport(false);
    setShowPrintPreview(true);
  }, [effectiveDay, weekOffset, activeShiftId]);

  const syncedPrintOptions = useMemo<PrintOptions>(
    () => ({ ...printOptions, weekOffset }),
    [printOptions, weekOffset],
  );


  return (
    <div className="flex min-h-0 flex-1 flex-col bg-zinc-100 dark:bg-zinc-950">
      <TopBar
        state={state}
        section={section}
        onSectionChange={setSection}
        view={view}
        onViewChange={setView}
        day={effectiveDay}
        onDayChange={setDay}
        weekOffset={weekOffset}
        onWeekOffsetChange={(offset) =>
          setWeekOffset(Math.max(-52, Math.min(52, offset)))
        }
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
              day={effectiveDay}
              weekOffset={weekOffset}
              shiftId={activeShiftId}
              conflicts={active}
              filterTeacherId={filterTeacherId}
              filterClassroomId={filterClassroomId}
              flashCellKey={flashCellKey}
              onOpenDictionaries={() => setShowDictionaries(true)}
              onOpenLesson={(lessonId) => setEditorTarget({ lessonId })}
              onCreateLesson={(classGroupId, slotId) =>
                setEditorTarget({ createAt: { classGroupId, slotId, day: effectiveDay } })
              }
              onMoveLesson={handleMoveLesson}
              onSwipeDay={handleSwipeDay}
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

      {showPrintPreview ? (
        <PrintPreviewModal
          state={state}
          options={syncedPrintOptions}
          onChange={setPrintOptions}
          onTriggerPrint={() => window.print()}
          onClose={() => setShowPrintPreview(false)}
        />
      ) : null}

      <ToastList />

      {/* Печатная версия A4 (альбомная ориентация), 1-в-1 совпадающая с окном предпросмотра и экспорта в PDF */}
      <div className="print-only">
        <PrintDocument state={state} options={syncedPrintOptions} />
      </div>
    </div>
  );
};

export default App;
