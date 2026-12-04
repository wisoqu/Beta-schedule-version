import { lessonOnDate, isCancelled } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Ban, MoveRight } from "lucide-react";
import type { Conflict, Lesson, ScheduleState } from "../types.ts";
import { classesOfShift, planMove } from "../lib/moves.ts";
import { effectiveSlotsForDay } from "../lib/templates.ts";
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

  const handlersRef = useRef({ onOpenLesson, onMoveLesson });
  handlersRef.current = { onOpenLesson, onMoveLesson };

  const classes = useMemo(() => classesOfShift(state, shiftId), [state, shiftId]);
  const slots = useMemo(
    () =>
      effectiveSlotsForDay(state, day)
        .filter((slot) => slot.shiftId === shiftId)
        .sort((a, b) => a.position - b.position),
    [state, day, shiftId],
  );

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

  const gridStyle = {
    gridTemplateColumns: `66px repeat(${classes.length}, minmax(146px, 1fr))`,
  } as React.CSSProperties;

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
    <div className="relative h-full">
      <div ref={scrollRef} className="screen-only h-full overflow-auto pb-16">
        <div className="grid w-max min-w-full gap-1.5 p-2.5" style={gridStyle}>
          {/* Левый верхний угол */}
          <div className="sticky left-0 top-0 z-40 flex items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100/95 px-1 py-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
            Урок
          </div>

          {/* Шапки классов */}
          {classes.map((classGroup) => (
            <div
              key={classGroup.id}
              className="sticky top-0 z-30 rounded-lg border border-zinc-200 bg-zinc-100/95 px-2.5 py-1.5 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95"
            >
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-[13px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
                  {classGroup.name}
                </span>
                <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  {lessonsCountByClass.get(classGroup.id) ?? 0} {t("board.lessons")}
                </span>
              </div>
              {classGroup.description ? (
                <p className="truncate text-[10px] leading-tight text-zinc-400 dark:text-zinc-500">
                  {classGroup.description}
                </p>
              ) : null}
            </div>
          ))}

          {/* Строки уроков по времени */}
          {slots.map((slot) => (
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
                  <span className="mt-0.5 max-w-full truncate px-0.5 text-[9px] font-semibold text-sky-700 dark:text-sky-300" title={slot.label}>
                    {slot.label}
                  </span>
                ) : null}
              </div>

              {classes.map((classGroup) => {
                const key = `${classGroup.id}|${slot.id}`;
                const lesson = lessonByCell.get(key);
                const cellKey = `${day}|${slot.id}|${classGroup.id}`;
                const isHover = hover?.classGroupId === classGroup.id && hover?.slotId === slot.id;
                const isFlash = flashCellKey === cellKey;
                const isDraggingOrigin = Boolean(
                  ghostLesson &&
                    (lesson?.id === ghostLesson.id || lesson?.id === ghostLesson.mergedWithId),
                );

                let hoverStyle =
                  "border-zinc-200/85 bg-white/65 dark:border-zinc-800 dark:bg-zinc-900/40";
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
                        className="group flex h-full min-h-[62px] w-full items-center justify-center rounded-lg text-[11px] font-medium text-zinc-400 transition hover:bg-sky-50/80 hover:text-sky-700 focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-zinc-600 dark:hover:bg-zinc-800/80 dark:hover:text-sky-300"
                      >
                        <span className="opacity-55 transition-opacity group-hover:opacity-100">
                          + Добавить
                        </span>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-white/80 px-3 py-1.5 text-xs font-semibold text-zinc-600 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              + Добавить {slots.length + 1}-й урок по времени
            </button>
          </div>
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
