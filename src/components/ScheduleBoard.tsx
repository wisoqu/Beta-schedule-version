import { lessonOnDate, isCancelled } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Ban,
  Copy,
  Eraser,
  Minus,
  MoveRight,
  Plus,
  X,
} from "lucide-react";
import type { Conflict, Lesson, ScheduleState } from "../types.ts";
import { classesOfShift, planMove } from "../lib/moves.ts";
import { activeTemplateForDay, effectiveSlotsForDay } from "../lib/templates.ts";
import {
  ALL_DAYS,
  extractClassGrade,
  getActiveDays,
  getTemplateColorStyle,
} from "../lib/bells.ts";
import {
  detectClassDayWindows,
  getLastOccupiedPosition,
  getVisibleSlotCountForClassDay,
  resolveTargetClassesForScope,
  type SlotScope,
} from "../lib/classSlots.ts";
import { LessonCard } from "./LessonCard.tsx";
import { groupClassesByGrade } from "../lib/parallelBlocks.ts";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { createDemoState } from "../data/seed.ts";

interface ScheduleBoardProps {
  state: ScheduleState;
  day: number;
  weekOffset: number;
  shiftId: string;
  /** Активные накладки (без отмеченных как «это не ошибка»). */
  conflicts: Conflict[];
  filterTeacherId: string;
  filterClassroomId: string;
  flashCellKey: string | null;
  onOpenLesson: (lessonId: string) => void;
  onOpenDictionaries: () => void;
  onCreateLesson: (classGroupId: string, slotId: string) => void;
  onMoveLesson: (lessonId: string, classGroupId: string, slotId: string) => void;
  onSwipeDay?: (direction: "prev" | "next") => void;
}

interface DragCell {
  classGroupId: string;
  slotId: string;
  element: HTMLElement;
}

interface DragInfo {
  lessonId: string;
  originClassId: string;
  originSlotId: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  cells: DragCell[];
  targetClassId: string | null;
  targetSlotId: string | null;
}

const DRAG_THRESHOLD = 5;

const SCOPE_LABELS: Record<SlotScope, string> = {
  class: "Только этот класс",
  grade: "Вся параллель",
  shift: "Вся смена",
};

export const ScheduleBoard: React.FC<ScheduleBoardProps> = ({
  state,
  day,
  weekOffset,
  shiftId,
  conflicts,
  filterTeacherId,
  filterClassroomId,
  flashCellKey,
  onOpenLesson,
  onOpenDictionaries,
  onCreateLesson,
  onMoveLesson,
  onSwipeDay,
}) => {
  const { t, pushToast } = useUI();
  const { dispatch, replaceState } = useScheduleStore();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const touchSwipeRef = useRef<{ x: number; y: number; scrollLeft: number } | null>(null);

  const [ghostLessonId, setGhostLessonId] = useState<string | null>(null);
  const [hover, setHover] = useState<{ classGroupId: string; slotId: string } | null>(null);

  // Этап 3: режим масштаба изменения числа уроков и быстрые операции копирования/очистки
  const [slotScope, setSlotScope] = useState<SlotScope>("class");
  const [showBulkPanel, setShowBulkPanel] = useState(false);
  const [bulkTab, setBulkTab] = useState<"day" | "class" | "parallel" | "clear">("day");

  const activeDays = useMemo(() => getActiveDays(state), [state]);
  const [bulkTargetDay, setBulkTargetDay] = useState<number>(
    activeDays.find((d) => d !== day) ?? 1,
  );
  const [bulkFromClassId, setBulkFromClassId] = useState<string>(state.classGroups[0]?.id ?? "");
  const [bulkToClassId, setBulkToClassId] = useState<string>(state.classGroups[1]?.id ?? "");
  const [bulkClassOnlyToday, setBulkClassOnlyToday] = useState<boolean>(true);
  const [bulkFromGrade, setBulkFromGrade] = useState<string>("5");
  const [bulkToGrade, setBulkToGrade] = useState<string>("6");
  const [bulkClearScope, setBulkClearScope] = useState<"class" | "grade" | "shift">("shift");
  const [bulkClearClassId, setBulkClearClassId] = useState<string>(state.classGroups[0]?.id ?? "");

  const handlersRef = useRef({ onOpenLesson, onMoveLesson });
  handlersRef.current = { onOpenLesson, onMoveLesson };

  const classes = useMemo(() => classesOfShift(state, shiftId), [state, shiftId]);
  const allShiftSlots = useMemo(
    () =>
      effectiveSlotsForDay(state, day)
        .filter((slot) => slot.shiftId === shiftId)
        .sort((a, b) => a.position - b.position),
    [state, day, shiftId],
  );

  /** Сколько строк уроков активно у каждого класса на выбранный день (Этап 3). */
  const visibleCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const cg of classes) {
      map.set(
        cg.id,
        getVisibleSlotCountForClassDay({
          state,
          classGroupId: cg.id,
          day,
          shiftSlots: allShiftSlots,
        }),
      );
    }
    return map;
  }, [classes, state, day, allShiftSlots]);

  /** Сетка строк доски рендерит ровно столько слотов, сколько максимум нужно видимым классам сегодня. */
  const maxBoardPosition = useMemo(() => {
    let maxPos = 1;
    for (const cg of classes) {
      const cnt = visibleCountByClass.get(cg.id) ?? 0;
      if (cnt > maxPos) maxPos = cnt;
    }
    return maxPos;
  }, [classes, visibleCountByClass]);

  const grades = useMemo(() => {
    const set = new Set<string>();
    for (const c of state.classGroups) {
      const g = extractClassGrade(c.name);
      if (g) set.add(g);
    }
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [state.classGroups]);

  const subjectById = useMemo(() => new Map(state.subjects.map((s) => [s.id, s])), [state.subjects]);
  const teacherById = useMemo(() => new Map(state.teachers.map((x) => [x.id, x])), [state.teachers]);
  const classroomById = useMemo(
    () => new Map(state.classrooms.map((c) => [c.id, c])),
    [state.classrooms],
  );

  /** Уроки текущего дня, разложенные по ячейкам. */
  const lessonByCell = useMemo(() => {
    const map = new Map<string, Lesson>();
    for (const lesson of state.lessons) {
      if (lesson.day !== day) continue;
      map.set(`${lesson.classGroupId}|${lesson.slotId}`, lesson);
    }
    return map;
  }, [state.lessons, day]);

  /** «Окна» внутри дня по каждому классу смены (Этап 3). */
  const windowsByClass = useMemo(() => {
    const dateIso = dateForDay(day, weekOffset);
    const map = new Map<string, Set<string>>();
    for (const cg of classes) {
      map.set(
        cg.id,
        detectClassDayWindows({
          lessons: state.lessons,
          classGroupId: cg.id,
          day,
          shiftSlots: allShiftSlots,
          cancelledCheck: (l) => isCancelled(l, dateIso),
        }),
      );
    }
    return map;
  }, [classes, state.lessons, day, weekOffset, allShiftSlots]);

  const lessonById = useMemo(() => new Map(state.lessons.map((l) => [l.id, l])), [state.lessons]);

  /** Уроки, попавшие в накладку. */
  const conflictLessonIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conflict of conflicts) {
      for (const id of conflict.lessonIds) ids.add(id);
    }
    return ids;
  }, [conflicts]);

  const classNameById = useMemo(
    () => new Map(state.classGroups.map((c) => [c.id, c.name])),
    [state.classGroups],
  );

  const lessonsCountByClass = useMemo(() => {
    const counts = new Map<string, number>();
    for (const classGroup of classes) {
      let count = 0;
      for (const slot of allShiftSlots) {
        if (lessonByCell.has(`${classGroup.id}|${slot.id}`)) count += 1;
      }
      counts.set(classGroup.id, count);
    }
    return counts;
  }, [classes, allShiftSlots, lessonByCell]);

  const updateGhostPosition = useCallback(() => {
    const info = dragRef.current;
    const ghost = ghostRef.current;
    if (!info || !ghost) return;
    ghost.style.left = `${info.x}px`;
    ghost.style.top = `${info.y}px`;
  }, []);

  const finishDrag = useCallback(() => {
    dragRef.current = null;
    document.body.style.cursor = "";
    setGhostLessonId(null);
    setHover(null);
  }, []);

  useEffect(() => {
    const hitTest = (x: number, y: number): DragCell | null => {
      const info = dragRef.current;
      if (!info) return null;
      for (const cell of info.cells) {
        const rect = cell.element.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          return cell;
        }
      }
      return null;
    };

    const onPointerMove = (event: PointerEvent) => {
      const info = dragRef.current;
      if (!info || event.pointerId !== info.pointerId) return;
      info.x = event.clientX;
      info.y = event.clientY;

      if (!info.active) {
        const distance = Math.hypot(info.x - info.startX, info.y - info.startY);
        if (distance < DRAG_THRESHOLD) return;
        info.active = true;
        document.body.style.cursor = "grabbing";
        setGhostLessonId(info.lessonId);
      }

      updateGhostPosition();

      const container = scrollRef.current;
      if (container) {
        const bounds = container.getBoundingClientRect();
        if (bounds.width > 0 && bounds.height > 0) {
          if (info.x < bounds.left + 64) container.scrollLeft -= 14;
          else if (info.x > bounds.right - 64) container.scrollLeft += 14;
          if (info.y < bounds.top + 56) container.scrollTop -= 12;
          else if (info.y > bounds.bottom - 56) container.scrollTop += 12;
        }
      }

      const hit = hitTest(info.x, info.y);
      if (!hit || hit.classGroupId !== info.targetClassId || hit.slotId !== info.targetSlotId) {
        info.targetClassId = hit?.classGroupId ?? null;
        info.targetSlotId = hit?.slotId ?? null;
        setHover(hit ? { classGroupId: hit.classGroupId, slotId: hit.slotId } : null);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const info = dragRef.current;
      if (!info || event.pointerId !== info.pointerId) return;
      const wasActive = info.active;
      const lessonId = info.lessonId;
      const originClassId = info.originClassId;
      const originSlotId = info.originSlotId;
      const targetClassId = info.targetClassId;
      const targetSlotId = info.targetSlotId;
      finishDrag();
      if (wasActive) {
        if (
          targetClassId &&
          targetSlotId &&
          !(targetClassId === originClassId && targetSlotId === originSlotId)
        ) {
          handlersRef.current.onMoveLesson(lessonId, targetClassId, targetSlotId);
        }
      } else {
        handlersRef.current.onOpenLesson(lessonId);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dragRef.current?.active) {
        finishDrag();
      }
    };

    const onPointerCancel = () => finishDrag();

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [finishDrag, updateGhostPosition]);

  const startDrag = useCallback((event: React.PointerEvent<HTMLDivElement>, lesson: Lesson) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const nodes = document.querySelectorAll<HTMLElement>("[data-board-cell]");
    const cells: DragCell[] = [];
    for (const node of Array.from(nodes)) {
      const classGroupId = node.dataset.classId;
      const slotId = node.dataset.slotId;
      if (!classGroupId || !slotId) continue;
      cells.push({ classGroupId, slotId, element: node });
    }
    dragRef.current = {
      lessonId: lesson.id,
      originClassId: lesson.classGroupId,
      originSlotId: lesson.slotId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
      cells,
      targetClassId: null,
      targetSlotId: null,
    };
  }, []);

  useEffect(() => {
    if (ghostLessonId && ghostRef.current) updateGhostPosition();
  }, [ghostLessonId, updateGhostPosition]);

  const ghostLesson = ghostLessonId ? lessonById.get(ghostLessonId) : undefined;

  const hoverStatus = useMemo(() => {
    if (!ghostLesson || !hover) return null;
    if (hover.classGroupId === ghostLesson.classGroupId && hover.slotId === ghostLesson.slotId) {
      return { kind: "same" as const };
    }
    const plan = planMove(state, ghostLesson.id, {
      classGroupId: hover.classGroupId,
      slotId: hover.slotId,
      day,
    });
    if (!plan.ok) return { kind: "blocked" as const };
    const occupant = lessonByCell.get(`${hover.classGroupId}|${hover.slotId}`);
    return { kind: occupant ? ("swap" as const) : ("move" as const) };
  }, [ghostLesson, hover, state, day, lessonByCell]);

  const handleAdjustClassSlots = (classGroupId: string, delta: number) => {
    const cg = state.classGroups.find((c) => c.id === classGroupId);
    if (!cg) return;
    if (delta < 0) {
      const targets = resolveTargetClassesForScope(state, classGroupId, slotScope);
      const blocked = targets.filter((target) => {
        const currentVisible = visibleCountByClass.get(target.id) ?? 0;
        const lastOcc = getLastOccupiedPosition(state, target.id, day, allShiftSlots);
        return currentVisible <= lastOcc && lastOcc > 0;
      });
      if (blocked.length === targets.length) {
        pushToast(
          `Нельзя скрыть ${
            visibleCountByClass.get(classGroupId) ?? 1
          }-й урок: в этой ячейке уже стоит занятие`,
          "error",
        );
        return;
      }
    }
    dispatch({
      type: "classSlots/adjust",
      classGroupId,
      day,
      delta,
      scope: slotScope,
    });
  };

  /** Блоки доски по параллелям — как на бумажном листе (5А–5Д, 7А–7Г, 9А–9Д, 10Ае/н…10Г, 11А–11Г). */
  const blocks = useMemo(() => groupClassesByGrade(classes), [classes]);

  if (classes.length === 0) {
    return (
      <div className="mx-auto my-8 max-w-xl rounded-2xl border border-zinc-200 bg-white p-7 text-center shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        <h2 className="text-xl font-bold">Начнём с классов</h2>
        <p className="mt-2.5 text-sm text-zinc-600 dark:text-zinc-300">
          В этой смене ещё нет классов (5–11). Добавьте классы и педагогов в разделе «Редактирование / Справочники» или загрузите готовый демонстрационный пример.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenDictionaries}
            className="rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"
          >
            Открыть справочники
          </button>
          {state.classGroups.length === 0 && state.lessons.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                replaceState(createDemoState());
                pushToast("Загружен демонстрационный пример расписания (5–11 классы)", "success");
              }}
              className="rounded-lg border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              Загрузить демо-пример
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full flex-col"
      onTouchStart={(e) => {
        if (e.touches.length !== 1 || !onSwipeDay) return;
        const touch = e.touches[0]!;
        touchSwipeRef.current = {
          x: touch.clientX,
          y: touch.clientY,
          scrollLeft: scrollRef.current?.scrollLeft ?? 0,
        };
      }}
      onTouchEnd={(e) => {
        const start = touchSwipeRef.current;
        touchSwipeRef.current = null;
        if (!start || !onSwipeDay || dragRef.current?.active || e.changedTouches.length !== 1) return;
        const end = e.changedTouches[0]!;
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        const scrolledHorizontally =
          Math.abs((scrollRef.current?.scrollLeft ?? 0) - start.scrollLeft) > 12;
        if (!scrolledHorizontally && Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.8) {
          onSwipeDay(dx < 0 ? "next" : "prev");
        }
      }}
    >
      {/* Компактная панель инструментов Этапа 3: масштаб «+ урок / − урок» и быстрые операции копирования/очистки */}
      <div className="screen-only flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/70 bg-white/80 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/75">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-zinc-500 dark:text-zinc-400">
            Кнопки «+ / − урок» в колонках меняют:
          </span>
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-700 dark:bg-zinc-800">
            {(["class", "grade", "shift"] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setSlotScope(sc)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                  slotScope === sc
                    ? "bg-white text-sky-800 shadow-xs dark:bg-zinc-900 dark:text-sky-300"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-300"
                }`}
              >
                {SCOPE_LABELS[sc]}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowBulkPanel((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
            showBulkPanel
              ? "border-sky-600 bg-sky-700 text-white"
              : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          }`}
        >
          <Copy size={13} />
          Копирование / Очистка дня
        </button>
      </div>

      {/* Раскрываемая панель быстрых операций: день→день, класс→класс, параллель→параллель, очистка дня */}
      {showBulkPanel ? (
        <div className="screen-only border-b border-zinc-200 bg-zinc-50/95 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/95">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["day", "День → День"],
                  ["class", "Класс → Класс"],
                  ["parallel", "Параллель → Параллель"],
                  ["clear", "Очистить день"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBulkTab(id)}
                  className={`rounded-lg px-2.5 py-1 font-bold transition ${
                    bulkTab === id
                      ? id === "clear"
                        ? "bg-red-600 text-white"
                        : "bg-sky-700 text-white"
                      : "bg-white text-zinc-700 hover:bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowBulkPanel(false)}
              aria-label="Скрыть панель операций"
              className="rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-800"
            >
              <X size={14} />
            </button>
          </div>

          {bulkTab === "day" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Скопировать все уроки смены с <b>{ALL_DAYS[day]?.full}</b> на:
              </span>
              <select
                aria-label="Целевой день для копирования"
                value={bulkTargetDay}
                onChange={(e) => setBulkTargetDay(Number(e.target.value))}
                className="min-w-[140px] rounded-lg border border-zinc-300 bg-white px-2.5 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                {activeDays
                  .filter((d) => d !== day)
                  .map((d) => (
                    <option key={d} value={d}>
                      {ALL_DAYS[d]?.full}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (day === bulkTargetDay) return;
                  dispatch({
                    type: "day/copyLessons",
                    fromDay: day,
                    toDay: bulkTargetDay,
                    shiftId,
                  });
                  pushToast(
                    `Скопировано: ${ALL_DAYS[day]?.short} → ${ALL_DAYS[bulkTargetDay]?.short}`,
                    "success",
                  );
                }}
                className="rounded-lg bg-sky-700 px-3 py-1 font-bold text-white hover:bg-sky-800"
              >
                Скопировать день
              </button>
            </div>
          ) : null}

          {bulkTab === "class" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>От класса:</span>
              <select
                aria-label="Исходный класс"
                value={bulkFromClassId}
                onChange={(e) => setBulkFromClassId(e.target.value)}
                className="min-w-[90px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                {state.classGroups
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <span>→ классу:</span>
              <select
                aria-label="Целевой класс"
                value={bulkToClassId}
                onChange={(e) => setBulkToClassId(e.target.value)}
                className="min-w-[90px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                {state.classGroups
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <label className="inline-flex items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={bulkClassOnlyToday}
                  onChange={(e) => setBulkClassOnlyToday(e.target.checked)}
                  className="accent-sky-700"
                />
                Только {ALL_DAYS[day]?.short} (иначе вся неделя)
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!bulkFromClassId || !bulkToClassId || bulkFromClassId === bulkToClassId) {
                    pushToast("Выберите два разных класса", "error");
                    return;
                  }
                  dispatch({
                    type: "class/copyLessons",
                    fromClassId: bulkFromClassId,
                    toClassId: bulkToClassId,
                    day: bulkClassOnlyToday ? day : undefined,
                  });
                  pushToast("Расписание класса скопировано", "success");
                }}
                className="rounded-lg bg-sky-700 px-3 py-1 font-bold text-white hover:bg-sky-800"
              >
                Скопировать классу
              </button>
            </div>
          ) : null}

          {bulkTab === "parallel" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>Параллель:</span>
              <select
                aria-label="Исходная параллель"
                value={bulkFromGrade}
                onChange={(e) => setBulkFromGrade(e.target.value)}
                className="min-w-[110px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                {grades.map((g) => (
                  <option key={g} value={g}>
                    {g}-е классы
                  </option>
                ))}
              </select>
              <span>→ в параллель:</span>
              <select
                aria-label="Целевая параллель"
                value={bulkToGrade}
                onChange={(e) => setBulkToGrade(e.target.value)}
                className="min-w-[110px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                {grades.map((g) => (
                  <option key={g} value={g}>
                    {g}-е классы
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={bulkClassOnlyToday}
                  onChange={(e) => setBulkClassOnlyToday(e.target.checked)}
                  className="accent-sky-700"
                />
                Только {ALL_DAYS[day]?.short} (иначе вся неделя)
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!bulkFromGrade || !bulkToGrade || bulkFromGrade === bulkToGrade) {
                    pushToast("Выберите две разные параллели", "error");
                    return;
                  }
                  dispatch({
                    type: "parallel/copyLessons",
                    fromGrade: bulkFromGrade,
                    toGrade: bulkToGrade,
                    day: bulkClassOnlyToday ? day : undefined,
                  });
                  pushToast(
                    `Скопирована параллель ${bulkFromGrade}-х → ${bulkToGrade}-х классов`,
                    "success",
                  );
                }}
                className="rounded-lg bg-sky-700 px-3 py-1 font-bold text-white hover:bg-sky-800"
              >
                Скопировать параллель
              </button>
            </div>
          ) : null}

          {bulkTab === "clear" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>Очистить день «{ALL_DAYS[day]?.full}»:</span>
              <select
                aria-label="Область очистки дня"
                value={bulkClearScope}
                onChange={(e) => setBulkClearScope(e.target.value as "class" | "grade" | "shift")}
                className="min-w-[155px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
              >
                <option value="shift">Вся текущая смена</option>
                <option value="grade">Параллель выбранного класса</option>
                <option value="class">Только один класс</option>
              </select>
              {bulkClearScope !== "shift" ? (
                <select
                  aria-label="Класс для очистки"
                  value={bulkClearClassId}
                  onChange={(e) => setBulkClearClassId(e.target.value)}
                  className="min-w-[90px] rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-800"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  const targets =
                    bulkClearScope === "shift"
                      ? classes
                      : resolveTargetClassesForScope(
                          state,
                          bulkClearClassId || classes[0]?.id || "",
                          bulkClearScope,
                        );
                  const ids = targets.map((c) => c.id);
                  const count = state.lessons.filter(
                    (l) => l.day === day && ids.includes(l.classGroupId),
                  ).length;
                  if (count === 0) {
                    pushToast("В выбранной области нет уроков на этот день", "info");
                    return;
                  }
                  if (
                    !window.confirm(
                      `Удалить уроки (${count} шт.) за ${ALL_DAYS[day]?.full} (${targets
                        .map((c) => c.name)
                        .join(", ")})?`,
                    )
                  ) {
                    return;
                  }
                  dispatch({ type: "day/clearLessons", day, classIds: ids });
                  pushToast(`Очищено уроков: ${count}`, "info");
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1 font-bold text-white hover:bg-red-700"
              >
                <Eraser size={13} /> Очистить
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div ref={scrollRef} className="screen-only min-h-0 flex-1 overflow-auto pb-16">
        <div className="grid grid-cols-1 gap-3 p-2.5 2xl:grid-cols-2">
          {blocks.map((block) => {
            const blockClasses = block.classes;
            let blockMaxPos = 1;
            for (const cg of blockClasses) {
              const cnt = visibleCountByClass.get(cg.id) ?? 0;
              if (cnt > blockMaxPos) blockMaxPos = cnt;
            }
            const blockSlots = allShiftSlots.filter((s) => s.position <= blockMaxPos);
            const blockGridStyle = {
              gridTemplateColumns: `68px repeat(${blockClasses.length}, minmax(150px, 1fr))`,
            } as React.CSSProperties;
            const blockOccupied = blockClasses.reduce(
              (acc, cg) => acc + (lessonsCountByClass.get(cg.id) ?? 0),
              0,
            );
            return (
              <section
                key={block.grade || "nog"}
                data-parallel-block={block.grade || "nog"}
                className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 bg-white/60 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/40"
              >
                {/* Шапка блока параллели — как заголовок таблицы на бумажном листе */}
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-100/90 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/90">
                  <div className="flex items-baseline gap-2">
                    <h3 className="text-sm font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
                      {block.title}
                    </h3>
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      {blockClasses.map((c) => c.name).join(", ")} · {blockOccupied} ур. · до {blockMaxPos} ур.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!blockClasses[0]) return;
                      dispatch({
                        type: "classSlots/set",
                        classGroupId: blockClasses[0].id,
                        day,
                        count: blockMaxPos + 1,
                        scope: "grade",
                      });
                      pushToast(
                        `Добавлен ${blockMaxPos + 1}-й урок для параллели ${block.grade || ""}`.trim(),
                        "success",
                      );
                    }}
                    title="Добавить следующий урок сразу для всей параллели"
                    className="rounded-lg border border-dashed border-zinc-300 bg-white/85 px-2 py-1 text-[11px] font-bold text-zinc-600 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    + {blockMaxPos + 1} параллели
                  </button>
                </header>

                <div className="overflow-x-auto">
                  <div className="grid w-max min-w-full gap-1.5 p-2" style={blockGridStyle}>
                    {/* Левый верхний угол */}
                    <div className="sticky left-0 z-20 flex items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100/95 px-1 py-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
                      Урок
                    </div>

                    {/* Шапки классов с компактными кнопками − / + урок и индикатором индивидуального шаблона */}
                    {blockClasses.map((classGroup) => {
                      const visibleCount = visibleCountByClass.get(classGroup.id) ?? blockSlots.length;
                      const occupiedCount = lessonsCountByClass.get(classGroup.id) ?? 0;
                      const winCount = windowsByClass.get(classGroup.id)?.size ?? 0;
                      const customClassTpl =
                        state.classTemplates?.[classGroup.id] ||
                        state.gradeTemplates?.[extractClassGrade(classGroup.name)]
                          ? activeTemplateForDay(state, day, classGroup.id)
                          : null;
                      const tplColor = customClassTpl ? getTemplateColorStyle(customClassTpl.color) : null;

                      return (
                        <div
                          key={classGroup.id}
                          className="rounded-lg border border-zinc-200 bg-zinc-100/95 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-900/95"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
                                {classGroup.name}
                              </span>
                              {customClassTpl && tplColor ? (
                                <span
                                  className={`h-2 w-2 rounded-full ${tplColor.dot}`}
                                  title={`Свой шаблон: ${customClassTpl.name}`}
                                />
                              ) : null}
                            </div>

                            {/* Управление количеством уроков класса в этот день (Этап 3) */}
                            <div className="inline-flex items-center gap-0.5 rounded-md border border-zinc-200/90 bg-white/90 px-1 py-0.5 dark:border-zinc-700 dark:bg-zinc-800">
                              <button
                                type="button"
                                aria-label={`Убрать урок у ${classGroup.name}`}
                                title={`Уменьшить сетку (${SCOPE_LABELS[slotScope].toLowerCase()})`}
                                onClick={() => handleAdjustClassSlots(classGroup.id, -1)}
                                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-700 dark:hover:text-white"
                              >
                                <Minus size={11} />
                              </button>
                              <span
                                className="min-w-[32px] text-center font-mono text-[10px] font-bold text-zinc-700 dark:text-zinc-200"
                                title={`Уроков поставлено: ${occupiedCount} · активная сетка класса: ${visibleCount} ур.`}
                              >
                                {occupiedCount}/{visibleCount}
                              </span>
                              <button
                                type="button"
                                aria-label={`Добавить урок у ${classGroup.name}`}
                                title={`Добавить слот урока (${SCOPE_LABELS[slotScope].toLowerCase()})`}
                                onClick={() => handleAdjustClassSlots(classGroup.id, 1)}
                                className="rounded p-0.5 text-sky-700 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-zinc-700"
                              >
                                <Plus size={11} />
                              </button>
                            </div>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-1">
                            {classGroup.description ? (
                              <p className="truncate text-[10px] leading-tight text-zinc-400 dark:text-zinc-500">
                                {classGroup.description}
                              </p>
                            ) : (
                              <span className="text-[10px] text-zinc-400">
                                {occupiedCount} {t("board.lessons")}
                              </span>
                            )}
                            {winCount > 0 ? (
                              <span className="shrink-0 rounded bg-amber-100 px-1 py-0 text-[9px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                {winCount} окн.
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}

                    {/* Строки уроков по времени */}
                    {blockSlots.map((slot) => (
                      <Fragment key={slot.id}>
                        <div className="sticky left-0 z-20 flex flex-col items-center justify-center rounded-lg border border-zinc-200/80 bg-zinc-50/95 px-1 py-1 text-center backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
                          <span className="font-mono text-xs font-extrabold leading-none text-zinc-700 dark:text-zinc-200">
                            {slot.position}
                          </span>
                          <span className="mt-0.5 font-mono text-[10px] leading-tight text-zinc-500 dark:text-zinc-400">
                            {slot.start}
                          </span>
                          <span className="font-mono text-[10px] leading-tight text-zinc-400 dark:text-zinc-500">
                            {slot.end}
                          </span>
                          {slot.label ? (
                            <span
                              className="mt-0.5 max-w-full truncate px-0.5 text-[9px] font-semibold text-sky-700 dark:text-sky-300"
                              title={slot.label}
                            >
                              {slot.label}
                            </span>
                          ) : null}
                        </div>

                        {blockClasses.map((classGroup) => {
                          const classVisibleCount = visibleCountByClass.get(classGroup.id) ?? blockSlots.length;
                          const key = `${classGroup.id}|${slot.id}`;
                          const lesson = lessonByCell.get(key);

                          // Этап 3: хвостовые неактивные слоты сверх лимита конкретного класса НЕ отображаются как пустые ячейки!
                          if (!lesson && slot.position > classVisibleCount) {
                            const isFirstHiddenRow = slot.position === classVisibleCount + 1;
                            return (
                              <div
                                key={key}
                                data-inactive-tail-cell="1"
                                className="flex min-h-[62px] items-start justify-center pt-1.5"
                              >
                                {isFirstHiddenRow ? (
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustClassSlots(classGroup.id, 1)}
                                    className="rounded-md border border-dashed border-zinc-300/80 px-2 py-1 text-[10px] font-semibold text-zinc-400 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 dark:border-zinc-800 dark:text-zinc-500 dark:hover:border-sky-600 dark:hover:bg-zinc-900 dark:hover:text-sky-300"
                                  >
                                    + {slot.position}-й урок ({classGroup.name})
                                  </button>
                                ) : null}
                              </div>
                            );
                          }

                          const isWindow = !lesson && (windowsByClass.get(classGroup.id)?.has(slot.id) ?? false);
                          const cellKey = `${day}|${slot.id}|${classGroup.id}`;
                          const isHover = hover?.classGroupId === classGroup.id && hover?.slotId === slot.id;
                          const isFlash = flashCellKey === cellKey;
                          const isDraggingOrigin = Boolean(
                            ghostLesson &&
                              (lesson?.id === ghostLesson.id || lesson?.id === ghostLesson.mergedWithId),
                          );

                          let hoverStyle = isWindow
                            ? "border-dashed border-amber-300 bg-amber-50/45 dark:border-amber-800/70 dark:bg-amber-950/20"
                            : "border-zinc-200/85 bg-white/65 dark:border-zinc-800 dark:bg-zinc-900/40";
                          if (isHover && hoverStatus) {
                            if (hoverStatus.kind === "blocked") {
                              hoverStyle =
                                "border-red-400 bg-red-50/80 ring-2 ring-red-400/60 dark:bg-red-950/40";
                            } else if (hoverStatus.kind === "swap") {
                              hoverStyle =
                                "border-amber-500 bg-amber-50/90 ring-2 ring-amber-400/70 dark:bg-amber-950/40";
                            } else if (hoverStatus.kind === "move") {
                              hoverStyle =
                                "border-sky-500 bg-sky-50/90 ring-2 ring-sky-400/70 dark:bg-sky-950/40";
                            }
                          }

                          let card: React.ReactNode = null;
                          if (lesson) {
                            const occurrence = lessonOnDate(lesson, dateForDay(day, weekOffset));
                            const partner = lesson.mergedWithId ? lessonById.get(lesson.mergedWithId) : undefined;
                            const partnerName = partner ? classNameById.get(partner.classGroupId) : undefined;
                            const conflict = conflictLessonIds.has(lesson.id);
                            const dimmed =
                              (filterTeacherId !== "" && occurrence.teacherId !== filterTeacherId) ||
                              (filterClassroomId !== "" && occurrence.classroomId !== filterClassroomId);

                            card = (
                              <div className="h-full w-full">
                                <LessonCard
                                  subject={subjectById.get(occurrence.subjectId)}
                                  teacher={teacherById.get(occurrence.teacherId)}
                                  classroom={classroomById.get(occurrence.classroomId)}
                                  note={occurrence.note}
                                  changed={Boolean(lesson.overrides?.[dateForDay(day, weekOffset)])}
                                  cancelled={isCancelled(lesson, dateForDay(day, weekOffset))}
                                  conflict={conflict}
                                  dimmed={dimmed}
                                  dragging={isDraggingOrigin}
                                  merged={Boolean(partner)}
                                  mergedLabel={partnerName}
                                  onPointerDown={(event) => startDrag(event, lesson)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      onOpenLesson(lesson.id);
                                    }
                                  }}
                                />
                              </div>
                            );
                          }

                          return (
                            <div
                              key={key}
                              data-board-cell="1"
                              data-class-id={classGroup.id}
                              data-slot-id={slot.id}
                              data-window-cell={isWindow ? "1" : undefined}
                              className={`relative min-h-[62px] rounded-lg border transition-colors ${hoverStyle} ${
                                isFlash ? "flash-cell" : ""
                              }`}
                            >
                              {card}
                              {!lesson ? (
                                <button
                                  type="button"
                                  onClick={() => onCreateLesson(classGroup.id, slot.id)}
                                  aria-label={`Добавить урок: ${classGroup.name}, ${slot.position} урок`}
                                  className="group flex h-full min-h-[62px] w-full flex-col items-center justify-center rounded-lg text-[11px] font-medium text-zinc-400 transition hover:bg-sky-50/80 hover:text-sky-700 focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-zinc-500 dark:hover:bg-zinc-800/80 dark:hover:text-sky-300"
                                >
                                  {isWindow ? (
                                    <>
                                      <span className="rounded bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                        Окно
                                      </span>
                                      <span className="mt-0.5 text-[10px] opacity-0 transition-opacity group-hover:opacity-100">
                                        + Заполнить
                                      </span>
                                    </>
                                  ) : (
                                    <span className="opacity-55 transition-opacity group-hover:opacity-100">
                                      + Добавить
                                    </span>
                                  )}
                                </button>
                              ) : null}

                              {isHover && hoverStatus && hoverStatus.kind !== "same" ? (
                                <div
                                  className={`pointer-events-none absolute -top-2.5 right-1.5 z-40 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow ${
                                    hoverStatus.kind === "blocked"
                                      ? "bg-red-600"
                                      : hoverStatus.kind === "swap"
                                        ? "bg-amber-600"
                                        : "bg-sky-600"
                                  }`}
                                >
                                  {hoverStatus.kind === "blocked" ? (
                                    <>
                                      <Ban size={10} /> Нельзя
                                    </>
                                  ) : hoverStatus.kind === "swap" ? (
                                    <>
                                      <ArrowLeftRight size={10} /> Обмен
                                    </>
                                  ) : (
                                    <>
                                      <MoveRight size={10} /> Сюда
                                    </>
                                  )}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </Fragment>
                    ))}

                    {/* Футер блока: быстрое добавление урока к любому классу прямо снизу его колонки */}
                    <div className="sticky left-0 z-20 flex items-center justify-center pt-1">
                      <span className="text-[10px] font-semibold text-zinc-400">+ урок</span>
                    </div>
                    {blockClasses.map((cg) => {
                      const cnt = visibleCountByClass.get(cg.id) ?? blockSlots.length;
                      if (cnt < blockMaxPos) {
                        return <div key={`foot-${cg.id}`} />;
                      }
                      return (
                        <div key={`foot-${cg.id}`} className="flex justify-center pt-1">
                          <button
                            type="button"
                            onClick={() => handleAdjustClassSlots(cg.id, 1)}
                            className="w-full rounded-lg border border-dashed border-zinc-300/80 bg-white/60 py-1 text-[11px] font-semibold text-zinc-500 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400 dark:hover:border-sky-600 dark:hover:text-sky-300"
                          >
                            + {cnt + 1}-й урок ({cg.name})
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* Глобальная кнопка: добавить следующий урок сразу для всей смены */}
        <div className="flex justify-center pb-4 pt-1">
          <button
            type="button"
            onClick={() => {
              if (!classes[0]) return;
              dispatch({
                type: "classSlots/set",
                classGroupId: classes[0].id,
                day,
                count: maxBoardPosition + 1,
                scope: "shift",
              });
              pushToast(
                `Добавлен ${maxBoardPosition + 1}-й урок для всей смены`,
                "success",
              );
            }}
            title="Добавить следующий урок сразу для всех классов смены"
            className="rounded-lg border border-dashed border-zinc-300 bg-white/85 px-3 py-1.5 text-[11px] font-bold text-zinc-600 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
          >
            + {maxBoardPosition + 1} всем
          </button>
        </div>
      </div>

      {ghostLesson ? (
        <div ref={ghostRef} className="drag-ghost w-[158px]">
          <LessonCard
            subject={subjectById.get(ghostLesson.subjectId)}
            teacher={teacherById.get(ghostLesson.teacherId)}
            classroom={classroomById.get(ghostLesson.classroomId)}
            merged={Boolean(ghostLesson.mergedWithId)}
          />
        </div>
      ) : null}
    </div>
  );
};
