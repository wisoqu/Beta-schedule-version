import { dateForDay } from "./lib/dates.ts";
import { isCancelled, lessonOnDate } from "./lib/occurrence.ts";
import { activeTemplateForDay } from "./lib/templates.ts";
import { getActiveDays, getTemplateColorStyle } from "./lib/bells.ts";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printOptions, setPrintOptions] = useState<PrintOptions>(() => ({
    period: "week",
    day: 0,
    weekOffset: 0,
    shiftFilter: state.shifts[0]?.id ?? "both",
    viewType: "classes",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  }));

  // Отложенный тултип (≥ 400 мс) над плашкой шаблона дня без перекрытия шапок классов (Этап 4)
  const [tplHintVisible, setTplHintVisible] = useState(false);
  const tplHintTimerRef = useRef<number | null>(null);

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

  const dayTpl = activeTemplateForDay(state, effectiveDay);
  const dayTplStyle = getTemplateColorStyle(dayTpl?.color);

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
            <div
              className="relative inline-flex items-center"
              onMouseEnter={() => {
                if (tplHintTimerRef.current) window.clearTimeout(tplHintTimerRef.current);
                tplHintTimerRef.current = window.setTimeout(() => setTplHintVisible(true), 450);
              }}
              onMouseLeave={() => {
                if (tplHintTimerRef.current) window.clearTimeout(tplHintTimerRef.current);
                setTplHintVisible(false);
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setTplHintVisible(false);
                  setSection("templates");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-bold transition ${dayTplStyle.badge}`}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${dayTplStyle.dot}`} />
                <span>Звонки дня: {dayTpl.name}</span>
              </button>
              {/* Аккуратный тултип с задержкой 450 мс ВПРАВО/ВВЕРХ, чтобы никогда не перекрывать шапки колонок классов снизу */}
              {tplHintVisible ? (
                <span
                  role="tooltip"
                  className="pointer-events-none hidden items-center rounded-md border border-zinc-200 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-white shadow-sm sm:ml-2 sm:inline-flex dark:border-zinc-700 dark:bg-zinc-800"
                >
                  Настроить шаблон звонков этого дня →
                </span>
              ) : null}
            </div>
          ) : null}

          <span className="hidden xl:inline text-zinc-500">
            Клавиши ← / → или 1–7 переключают дни · Клик — редактировать · Перетаскивание — перенос/обмен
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
