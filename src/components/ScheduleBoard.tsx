import { lessonOnDate, isCancelled } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Conflict, Lesson, ScheduleState } from "../types.ts";
import { classesOfShift } from "../lib/moves.ts";
import { LessonCard } from "./LessonCard.tsx";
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
}

interface DragCell {
  classGroupId: string;
  slotId: string;
  element: HTMLElement;
}

interface DragInfo {
  lessonId: string;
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

const DRAG_THRESHOLD = 6;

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
}) => {
  const { t, pushToast } = useUI();
  const { dispatch, replaceState } = useScheduleStore();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const [ghostLessonId, setGhostLessonId] = useState<string | null>(null);
  const [hover, setHover] = useState<{ classGroupId: string; slotId: string } | null>(null);

  // Актуальные обработчики — чтобы не переподписывать слушатели окна.
  const handlersRef = useRef({ onOpenLesson, onMoveLesson });
  handlersRef.current = { onOpenLesson, onMoveLesson };

  const classes = useMemo(() => classesOfShift(state, shiftId), [state, shiftId]);
  const slots = useMemo(
    () =>
      state.slots
        .filter((slot) => slot.shiftId === shiftId)
        .sort((a, b) => a.position - b.position),
    [state.slots, shiftId],
  );

  const subjectById = useMemo(() => new Map(state.subjects.map((s) => [s.id, s])), [state.subjects]);
  const teacherById = useMemo(() => new Map(state.teachers.map((t) => [t.id, t])), [state.teachers]);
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
      for (const slot of slots) {
        if (lessonByCell.has(`${classGroup.id}|${slot.id}`)) count += 1;
      }
      counts.set(classGroup.id, count);
    }
    return counts;
  }, [classes, slots, lessonByCell]);

  const updateGhostPosition = useCallback(() => {
    const info = dragRef.current;
    const ghost = ghostRef.current;
    if (!info || !ghost) return;
    ghost.style.left = `${info.x}px`;
    ghost.style.top = `${info.y}px`;
  }, []);

  const finishDrag = useCallback(() => {
    dragRef.current = null;
    setGhostLessonId(null);
    setHover(null);
  }, []);

  useEffect(() => {
    const hitTest = (x: number, y: number): DragCell | null => {
      const info = dragRef.current;
      if (!info) return null;
      for (const cell of info.cells) {
        const rect = cell.element.getBoundingClientRect();
        if (
          x >= rect.left &&
          x <= rect.right &&
          y >= rect.top &&
          y <= rect.bottom
        ) {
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
        setGhostLessonId(info.lessonId);
      }

      updateGhostPosition();

      const container = scrollRef.current;
      if (container) {
        const bounds = container.getBoundingClientRect();
        if (info.x < bounds.left + 70) container.scrollLeft -= 14;
        else if (info.x > bounds.right - 70) container.scrollLeft += 14;
        if (info.y < bounds.top + 60) container.scrollTop -= 12;
        else if (info.y > bounds.bottom - 60) container.scrollTop += 12;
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
      const targetClassId = info.targetClassId;
      const targetSlotId = info.targetSlotId;
      finishDrag();
      if (wasActive) {
        if (targetClassId && targetSlotId) {
          handlersRef.current.onMoveLesson(lessonId, targetClassId, targetSlotId);
        }
      } else {
        handlersRef.current.onOpenLesson(lessonId);
      }
    };

    const onPointerCancel = () => {
      finishDrag();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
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

  const gridStyle = {
    gridTemplateColumns: `78px repeat(${classes.length}, minmax(180px, 1fr))`,
    "--gap": "12px",
  } as React.CSSProperties;

  if (classes.length === 0) {
    return (
      <div className="mx-auto my-10 max-w-xl rounded-2xl border border-zinc-200 bg-white p-7 text-center shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        <h2 className="text-xl font-bold">Начнём с классов</h2>
        <p className="mt-3 text-base text-zinc-600 dark:text-zinc-300">
          Для этой смены ещё нет классов. Добавьте классы и педагогов в справочниках или загрузите готовое демонстрационное расписание для знакомства с доской.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenDictionaries}
            className="rounded-lg bg-sky-700 px-5 py-3 font-semibold text-white hover:bg-sky-800"
          >
            Открыть справочники
          </button>
          {state.classGroups.length === 0 && state.lessons.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                replaceState(createDemoState());
                pushToast("Загружен демонстрационный пример расписания", "success");
              }}
              className="rounded-lg border border-zinc-300 bg-white px-5 py-3 font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              Загрузить демо-пример
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <div ref={scrollRef} className="screen-only h-full overflow-auto pb-24">
        <div className="grid w-max min-w-full gap-3 p-3" style={gridStyle}>
          <div className="sticky left-0 top-0 z-40 rounded-xl border border-zinc-200 bg-zinc-100/95 p-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95" />
          {classes.map((classGroup) => (
            <div
              key={classGroup.id}
              className="sticky top-0 z-30 rounded-xl border border-zinc-200 bg-zinc-100/95 px-3 py-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-extrabold tracking-tight">{classGroup.name}</span>
                <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  {lessonsCountByClass.get(classGroup.id) ?? 0} {t("board.lessons")}
                </span>
              </div>
            </div>
          ))}

          {slots.map((slot) => (
            <Fragment key={slot.id}>
              <div className="sticky left-0 z-20 flex flex-col items-center justify-start rounded-xl bg-zinc-50/95 px-1 pt-2 text-center dark:bg-zinc-900/95">
                <span className="font-mono text-xs font-bold text-zinc-500 dark:text-zinc-400">
                  {slot.position}
                </span>
                <span className="font-mono text-xs leading-tight text-zinc-500 dark:text-zinc-500">
                  {slot.start}
                </span>
                <span className="font-mono text-xs leading-tight text-zinc-500 dark:text-zinc-500">
                  {slot.end}
                </span>
              </div>

              {classes.map((classGroup) => {
                const key = `${classGroup.id}|${slot.id}`;
                const lesson = lessonByCell.get(key);
                const cellKey = `${day}|${slot.id}|${classGroup.id}`;
                const isHover = hover?.classGroupId === classGroup.id && hover?.slotId === slot.id;
                const isFlash = flashCellKey === cellKey;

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
                    <div className="absolute inset-y-0 left-0 right-0">
                      <LessonCard
                        subject={subjectById.get(occurrence.subjectId)}
                        teacher={teacherById.get(occurrence.teacherId)}
                        classroom={classroomById.get(occurrence.classroomId)}
                        note={occurrence.note}
                        changed={Boolean(lesson.overrides?.[dateForDay(day, weekOffset)])}
                        cancelled={isCancelled(lesson, dateForDay(day, weekOffset))}
                        conflict={conflict}
                        dimmed={dimmed}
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
                    className={`relative min-h-[124px] rounded-xl border transition ${
                      isHover
                        ? "border-sky-500 bg-sky-50/80 ring-2 ring-sky-400/60 dark:bg-sky-950/40"
                        : "border-zinc-200 bg-white/60 dark:border-zinc-800 dark:bg-zinc-900/40"
                    } ${isFlash ? "flash-cell" : ""}`}
                  >
                    {card}
                    {!lesson ? (
                      <button type="button" onClick={() => onCreateLesson(classGroup.id, slot.id)} aria-label={`Добавить урок: ${classGroup.name}, ${slot.position} урок`} className="flex min-h-[124px] w-full items-center justify-center rounded-xl text-sm font-medium text-zinc-500 hover:bg-sky-50 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 dark:hover:bg-zinc-800">+ Добавить</button>
                    ) : null}
                  </div>
                );
              })}
            </Fragment>
          ))}

          <div className="col-span-full pt-1">
            <button
              type="button"
              onClick={() => {
                const last = slots[slots.length - 1];
                const [h, m] = (last?.end ?? "07:35").split(":").map(Number);
                const startMin = (h ?? 7) * 60 + (m ?? 35) + 10;
                const fmt = (n: number) =>
                  `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
                dispatch({
                  type: "slot/add",
                  shiftId,
                  start: fmt(startMin),
                  end: fmt(startMin + 45),
                });
                pushToast("Добавлена строка урока в текущую смену", "success");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-zinc-300 bg-white/70 px-4 py-2.5 text-xs font-semibold text-zinc-600 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              + Добавить строку урока по времени ({slots.length + 1}-й урок)
            </button>
          </div>
        </div>
      </div>

      {ghostLesson ? (
        <div ref={ghostRef} className="drag-ghost w-[160px]">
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
