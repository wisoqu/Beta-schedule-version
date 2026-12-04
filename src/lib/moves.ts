import type { Assignment } from "./actions.ts";
import type { ClassGroup, Lesson, ScheduleState } from "../types.ts";

export interface MoveTarget {
  classGroupId: string;
  slotId: string;
  day: number;
}

export type MovePlan =
  | { ok: true; changes: Assignment[] }
  | { ok: false; reason: "merged-occupied" | "not-found" | "shift-mismatch" };

/** Классы смены, отсортированные по порядку (порядок = колонки на доске). */
export function classesOfShift(state: ScheduleState, shiftId: string): ClassGroup[] {
  return state.classGroups
    .filter((c) => c.shiftId === shiftId)
    .sort((a, b) => a.order - b.order);
}

/**
 * Планирует перенос урока (или совмещённой пары) на другую ячейку.
 *
 * Поведение повторяет доску с бумажками: если целевая ячейка занята,
 * находящийся там урок меняется местами с переносимым. Для совмещёнки
 * переносятся сразу две записи, а если в целевой ячейке стоит чужая
 * совмещёнка — перенос блокируется, чтобы не разорвать пару.
 */
export function planMove(
  state: ScheduleState,
  lessonId: string,
  target: MoveTarget,
): MovePlan {
  const lesson = state.lessons.find((l) => l.id === lessonId);
  if (!lesson) return { ok: false, reason: "not-found" };

  const targetClass = state.classGroups.find((c) => c.id === target.classGroupId);
  const targetSlot = state.slots.find((s) => s.id === target.slotId);
  if (!targetClass || !targetSlot) return { ok: false, reason: "not-found" };
  if (targetClass.shiftId !== targetSlot.shiftId) {
    return { ok: false, reason: "shift-mismatch" };
  }

  const shiftClasses = classesOfShift(state, targetClass.shiftId);
  const targetIndex = shiftClasses.findIndex((c) => c.id === targetClass.id);
  if (targetIndex < 0) return { ok: false, reason: "not-found" };

  // Переносимый набор: одиночный урок либо пара совмещёнки.
  const moving: Lesson[] = [lesson];
  let partner: Lesson | undefined;
  if (lesson.mergedWithId) {
    partner = state.lessons.find((l) => l.id === lesson.mergedWithId);
    if (partner) moving.push(partner);
  }

  const targetClassIds: string[] = [target.classGroupId];
  if (partner) {
    // A combined lesson belongs to these exact classes, not their neighbours.
    // Time may be changed for the pair, but changing either class requires unmerging first.
    if (target.classGroupId !== lesson.classGroupId) return { ok: false, reason: "merged-occupied" };
    targetClassIds.push(partner.classGroupId);
  }

  const movingIds = new Set(moving.map((l) => l.id));
  const occupied = new Map<string, Lesson>();
  for (const l of state.lessons) {
    occupied.set(`${l.day}|${l.slotId}|${l.classGroupId}`, l);
  }

  const changes: Assignment[] = [];
  const displaced: Array<{ lesson: Lesson; to: Assignment }> = [];

  for (let index = 0; index < moving.length; index += 1) {
    const moved = moving[index];
    if (!moved) continue;
    const classGroupId = targetClassIds[index] ?? targetClassIds[targetClassIds.length - 1]!;
    const assignment: Assignment = {
      lessonId: moved.id,
      classGroupId,
      slotId: target.slotId,
      day: target.day,
    };
    changes.push(assignment);

    const occupant = occupied.get(`${target.day}|${target.slotId}|${classGroupId}`);
    if (!occupant || movingIds.has(occupant.id)) continue;

    // Чужая совмещёнка в целевой ячейке — перенос невозможен.
    if (occupant.mergedWithId && !movingIds.has(occupant.mergedWithId)) {
      return { ok: false, reason: "merged-occupied" };
    }

    displaced.push({
      lesson: occupant,
      to: {
        lessonId: occupant.id,
        classGroupId: moved.classGroupId,
        slotId: moved.slotId,
        day: moved.day,
      },
    });
  }

  if (changes.length !== moving.length) {
    return { ok: false, reason: "not-found" };
  }

  return { ok: true, changes: [...changes, ...displaced.map((d) => d.to)] };
}
