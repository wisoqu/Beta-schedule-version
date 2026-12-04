import { makeId } from "./ids.ts";
import { extractClassGrade, recalculateShiftSlots, defaultShiftBellConfig } from "./bells.ts";
import type { ClassGroup, Lesson, LessonSlot, ScheduleState } from "../types.ts";

export type SlotScope = "class" | "grade" | "shift";

export function classDayKey(classGroupId: string, day: number): string {
  return `${classGroupId}|${day}`;
}

/**
 * Классы смены, попадающие в выбранную область применения (конкретный класс / вся параллель / вся смена).
 */
export function resolveTargetClassesForScope(
  state: ScheduleState,
  classGroupId: string,
  scope: SlotScope,
): ClassGroup[] {
  const origin = state.classGroups.find((c) => c.id === classGroupId);
  if (!origin) return [];
  const shiftClasses = state.classGroups.filter((c) => c.shiftId === origin.shiftId);
  if (scope === "class") return [origin];
  if (scope === "shift") return shiftClasses;
  const originGrade = extractClassGrade(origin.name);
  if (!originGrade) return [origin];
  return shiftClasses.filter((c) => extractClassGrade(c.name) === originGrade);
}

/**
 * Максимальная позиция реально занятого уроком слота у класса в указанный день (0, если уроков нет).
 */
export function getLastOccupiedPosition(
  state: ScheduleState,
  classGroupId: string,
  day: number,
  shiftSlots: LessonSlot[],
): number {
  const posBySlotId = new Map(shiftSlots.map((s) => [s.id, s.position]));
  let maxPos = 0;
  for (const l of state.lessons) {
    if (l.classGroupId === classGroupId && l.day === day) {
      const p = posBySlotId.get(l.slotId) ?? 0;
      if (p > maxPos) maxPos = p;
    }
  }
  return maxPos;
}

/**
 * Сколько строк уроков показывать для конкретного класса в конкретный день (Этап 3):
 * - Если для `${classGroupId}|${day}` задан явный счётчик в `classDaySlotCounts`, берём `max(явный_счётчик, последний_занятый_слот)`.
 * - Если у класса в этот день уже есть уроки, по умолчанию показываем ровно до последнего занятого урока (пустые хвостовые слоты НЕ рендерятся!),
 *   но если уроков в этот день у класса вообще 0 — показываем стартовую сетку (например 6 слотов или длину смены), чтобы завуч мог ставить первые уроки без лишних кликов.
 */
export function getVisibleSlotCountForClassDay(params: {
  state: ScheduleState;
  classGroupId: string;
  day: number;
  shiftSlots: LessonSlot[];
}): number {
  const { state, classGroupId, day, shiftSlots } = params;
  const lastOccupied = getLastOccupiedPosition(state, classGroupId, day, shiftSlots);
  const explicit = state.classDaySlotCounts?.[classDayKey(classGroupId, day)];
  if (explicit !== undefined) {
    return Math.max(lastOccupied, explicit);
  }
  if (lastOccupied > 0) {
    return lastOccupied;
  }
  // Для полностью пустого дня класса показываем стандартные базовые слоты (до 6 или сколько есть в смене)
  return Math.min(shiftSlots.length, 6);
}

/**
 * Вычисляет позиции (1-based) «окон» внутри дня класса:
 * пустые слоты строго между первым и последним реально стоящим уроком этого дня.
 */
export function detectClassDayWindows(params: {
  lessons: Lesson[];
  classGroupId: string;
  day: number;
  shiftSlots: LessonSlot[];
  cancelledCheck?: (lesson: Lesson) => boolean;
}): Set<string> {
  const { lessons, classGroupId, day, shiftSlots, cancelledCheck } = params;
  const sortedSlots = [...shiftSlots].sort((a, b) => a.position - b.position);
  const occupiedSlotIds = new Set<string>();
  for (const l of lessons) {
    if (l.classGroupId !== classGroupId || l.day !== day) continue;
    if (cancelledCheck && cancelledCheck(l)) continue;
    occupiedSlotIds.add(l.slotId);
  }

  let firstIdx = -1;
  let lastIdx = -1;
  for (let i = 0; i < sortedSlots.length; i += 1) {
    if (occupiedSlotIds.has(sortedSlots[i]!.id)) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    }
  }

  const windowSlotIds = new Set<string>();
  if (firstIdx >= 0 && lastIdx > firstIdx) {
    for (let i = firstIdx + 1; i < lastIdx; i += 1) {
      const slot = sortedSlots[i]!;
      if (!occupiedSlotIds.has(slot.id)) {
        windowSlotIds.add(slot.id);
      }
    }
  }
  return windowSlotIds;
}

/**
 * Гарантирует, что в `state.slots` (и в шаблонах) у смены есть слот с номером `requiredCount`.
 * Если завуч нажал «+ урок» у 10А до 9-го или 11-го урока, а в смене было только 7 слотов,
 * автоматически достраивает недостающие слоты по параметрам звонков смены.
 */
export function ensureShiftHasPosition(state: ScheduleState, shiftId: string, requiredCount: number): void {
  const shiftIndex = Math.max(0, state.shifts.findIndex((s) => s.id === shiftId));
  const currentShiftSlots = state.slots
    .filter((s) => s.shiftId === shiftId)
    .sort((a, b) => a.position - b.position);

  if (currentShiftSlots.length >= requiredCount) return;

  const baseCfg =
    state.bellConfigs?.[shiftId] ?? defaultShiftBellConfig(shiftIndex, currentShiftSlots);
  const expandedCfg = { ...baseCfg, lessonsCount: requiredCount };
  const rebuilt = recalculateShiftSlots({
    shiftId,
    config: expandedCfg,
    existingSlots: currentShiftSlots,
    preserveSlotIds: currentShiftSlots,
  });

  state.slots = [...state.slots.filter((s) => s.shiftId !== shiftId), ...rebuilt];

  // Синхронно дополняем шаблоны, если в них меньше слотов, чтобы время слота бралось из шаблона
  if (Array.isArray(state.templates)) {
    for (const tpl of state.templates) {
      const tplShiftSlots = tpl.slots
        .filter((s) => s.shiftId === shiftId)
        .sort((a, b) => a.position - b.position);
      if (tplShiftSlots.length < requiredCount) {
        const tplCfg = tpl.shiftConfigs?.[shiftId] ?? baseCfg;
        const tplRebuilt = recalculateShiftSlots({
          shiftId,
          config: { ...tplCfg, lessonsCount: requiredCount },
          existingSlots: tplShiftSlots,
          preserveSlotIds: rebuilt,
        });
        tpl.slots = [...tpl.slots.filter((s) => s.shiftId !== shiftId), ...tplRebuilt];
      }
    }
  }
}

/**
 * Подбирает неиспользуемые хвостовые слоты смены из `state.slots`, если ни один класс и ни один урок
 * больше не ссылаются на них (например, удалили 11-й урок и уменьшили счётчик).
 */
export function pruneUnusedTrailingSlots(state: ScheduleState, shiftId: string, minKeep = 6): void {
  const shiftClasses = state.classGroups.filter((c) => c.shiftId === shiftId);
  const shiftSlots = state.slots
    .filter((s) => s.shiftId === shiftId)
    .sort((a, b) => a.position - b.position);
  if (shiftSlots.length <= minKeep) return;

  const posBySlotId = new Map(shiftSlots.map((s) => [s.id, s.position]));
  let maxNeeded = minKeep;

  for (const l of state.lessons) {
    const p = posBySlotId.get(l.slotId) ?? 0;
    if (p > maxNeeded) maxNeeded = p;
  }

  if (state.classDaySlotCounts) {
    for (const cg of shiftClasses) {
      for (let d = 0; d <= 6; d += 1) {
        const c = state.classDaySlotCounts[classDayKey(cg.id, d)];
        if (c !== undefined && c > maxNeeded) maxNeeded = c;
      }
    }
  }

  if (maxNeeded < shiftSlots.length) {
    const removeIds = new Set(
      shiftSlots.filter((s) => s.position > maxNeeded).map((s) => s.id),
    );
    state.slots = state.slots.filter((s) => !removeIds.has(s.id));
  }
}

/**
 * Копирует уроки одного класса за день `fromDay` в день `toDay` этого же класса.
 */
export function copyClassDayToDay(params: {
  state: ScheduleState;
  classGroupId: string;
  fromDay: number;
  toDay: number;
}): ScheduleState {
  const { state, classGroupId, fromDay, toDay } = params;
  if (fromDay === toDay) return state;
  const next = structuredClone(state);

  // Удаляем старые уроки в целевом дне у этого класса (разрывая совмещёнку у партнёров, если была)
  const removed = new Set(
    next.lessons
      .filter((l) => l.classGroupId === classGroupId && l.day === toDay)
      .map((l) => l.id),
  );
  next.lessons = next.lessons.filter((l) => !removed.has(l.id));
  for (const l of next.lessons) {
    if (l.mergedWithId && removed.has(l.mergedWithId)) l.mergedWithId = null;
  }

  const srcLessons = next.lessons.filter(
    (l) => l.classGroupId === classGroupId && l.day === fromDay,
  );
  for (const src of srcLessons) {
    next.lessons.push({
      id: makeId("lesson"),
      classGroupId,
      day: toDay,
      slotId: src.slotId,
      subjectId: src.subjectId,
      teacherId: src.teacherId,
      classroomId: src.classroomId,
      note: src.note,
      mergedWithId: null,
    });
  }

  if (next.classDaySlotCounts?.[classDayKey(classGroupId, fromDay)] !== undefined) {
    next.classDaySlotCounts = {
      ...next.classDaySlotCounts,
      [classDayKey(classGroupId, toDay)]: next.classDaySlotCounts[classDayKey(classGroupId, fromDay)]!,
    };
  }
  return next;
}

/**
 * Копирует расписание от класса `fromClassId` к классу `toClassId` (на один день `day` или на всю неделю `day === undefined`).
 * Корректно сопоставляет слоты по `position`, даже если классы в разных сменах.
 */
export function copyClassToClass(params: {
  state: ScheduleState;
  fromClassId: string;
  toClassId: string;
  day?: number;
}): ScheduleState {
  const { state, fromClassId, toClassId, day } = params;
  if (fromClassId === toClassId) return state;
  const fromClass = state.classGroups.find((c) => c.id === fromClassId);
  const toClass = state.classGroups.find((c) => c.id === toClassId);
  if (!fromClass || !toClass) return state;

  const next = structuredClone(state);
  const slotById = new Map(next.slots.map((s) => [s.id, s]));
  const targetSlotByPos = new Map(
    next.slots.filter((s) => s.shiftId === toClass.shiftId).map((s) => [s.position, s.id]),
  );

  const matchDay = (d: number) => day === undefined || d === day;

  const removed = new Set(
    next.lessons
      .filter((l) => l.classGroupId === toClassId && matchDay(l.day))
      .map((l) => l.id),
  );
  next.lessons = next.lessons.filter((l) => !removed.has(l.id));
  for (const l of next.lessons) {
    if (l.mergedWithId && removed.has(l.mergedWithId)) l.mergedWithId = null;
  }

  const srcLessons = next.lessons.filter(
    (l) => l.classGroupId === fromClassId && matchDay(l.day),
  );
  for (const src of srcLessons) {
    const pos = slotById.get(src.slotId)?.position;
    if (!pos) continue;
    if (!targetSlotByPos.has(pos)) {
      ensureShiftHasPosition(next, toClass.shiftId, pos);
      for (const s of next.slots) {
        if (s.shiftId === toClass.shiftId) targetSlotByPos.set(s.position, s.id);
      }
    }
    const targetSlotId = targetSlotByPos.get(pos);
    if (!targetSlotId) continue;

    next.lessons.push({
      id: makeId("lesson"),
      classGroupId: toClassId,
      day: src.day,
      slotId: targetSlotId,
      subjectId: src.subjectId,
      teacherId: src.teacherId,
      classroomId: src.classroomId,
      note: src.note,
      mergedWithId: null,
    });
  }

  if (next.classDaySlotCounts) {
    const daysToSync = day !== undefined ? [day] : [0, 1, 2, 3, 4, 5, 6];
    for (const d of daysToSync) {
      const cnt = next.classDaySlotCounts[classDayKey(fromClassId, d)];
      if (cnt !== undefined) {
        next.classDaySlotCounts[classDayKey(toClassId, d)] = cnt;
      }
    }
  }

  return next;
}

/**
 * Копирует расписание параллели `fromGrade` (например "5") в параллель `toGrade` (например "6"):
 * сопоставляет классы по литере (5А→6А, 5Б→6Б), а при несовпадении литер — по порядковому номеру в параллели.
 */
export function copyParallelToParallel(params: {
  state: ScheduleState;
  fromGrade: string;
  toGrade: string;
  day?: number;
}): { next: ScheduleState; copiedPairs: number } {
  const { state, fromGrade, toGrade, day } = params;
  if (!fromGrade || !toGrade || fromGrade === toGrade) return { next: state, copiedPairs: 0 };

  const extractSuffix = (name: string) => name.trim().replace(/^\d{1,2}\s*/, "").toUpperCase();
  const srcClasses = state.classGroups
    .filter((c) => extractClassGrade(c.name) === fromGrade)
    .sort((a, b) => a.order - b.order);
  const dstClasses = state.classGroups
    .filter((c) => extractClassGrade(c.name) === toGrade)
    .sort((a, b) => a.order - b.order);

  let current = state;
  let copiedPairs = 0;

  for (let i = 0; i < dstClasses.length; i += 1) {
    const dst = dstClasses[i]!;
    const suffix = extractSuffix(dst.name);
    const src =
      srcClasses.find((s) => extractSuffix(s.name) === suffix) ??
      srcClasses[i] ??
      srcClasses[0];
    if (!src) continue;
    current = copyClassToClass({
      state: current,
      fromClassId: src.id,
      toClassId: dst.id,
      day,
    });
    copiedPairs += 1;
  }

  return { next: current, copiedPairs };
}

/**
 * Очищает уроки выбранного дня: для одного класса, параллели или всей смены.
 */
export function clearLessonsForDay(params: {
  state: ScheduleState;
  day: number;
  classIds: string[];
}): ScheduleState {
  const { state, day, classIds } = params;
  const targetSet = new Set(classIds);
  const next = structuredClone(state);

  const removedIds = new Set(
    next.lessons
      .filter((l) => l.day === day && targetSet.has(l.classGroupId))
      .map((l) => l.id),
  );
  next.lessons = next.lessons.filter((l) => !removedIds.has(l.id));
  for (const l of next.lessons) {
    if (l.mergedWithId && removedIds.has(l.mergedWithId)) l.mergedWithId = null;
  }
  return next;
}
