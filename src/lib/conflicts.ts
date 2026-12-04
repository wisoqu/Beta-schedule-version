import type {
  Conflict,
  ConflictType,
  Lesson,
  LessonSlot,
  ScheduleState,
} from "../types.ts";
import { parseTime, rangesOverlap, type TimeRange } from "./time.ts";
import { effectiveSlotsForDay } from "./templates.ts";

export interface ConflictContext {
  lessons: Lesson[];
  slots: LessonSlot[];
  slotsByDay?: Map<number, Map<string, LessonSlot>>;
  teachers: Map<string, string>;
  classrooms: Map<string, string>;
  subjects: Map<string, string>;
  classGroups: Map<string, string>;
}

export function buildContext(state: ScheduleState): ConflictContext {
  const slotsByDay = new Map<number, Map<string, LessonSlot>>();
  for (let d = 0; d < 7; d += 1) {
    const daySlots = effectiveSlotsForDay(state, d);
    slotsByDay.set(d, new Map(daySlots.map((s) => [s.id, s])));
  }
  return {
    lessons: state.lessons,
    slots: state.slots,
    slotsByDay,
    teachers: new Map(state.teachers.map((t) => [t.id, t.fullName])),
    classrooms: new Map(state.classrooms.map((c) => [c.id, c.name])),
    subjects: new Map(state.subjects.map((s) => [s.id, s.name])),
    classGroups: new Map(state.classGroups.map((c) => [c.id, c.name])),
  };
}

function slotRange(slot: LessonSlot | undefined): TimeRange | null {
  if (!slot) return null;
  return { start: parseTime(slot.start), end: parseTime(slot.end) };
}

/**
 * Ключ конфликта: тип + пара уроков. Он меняется, если завучи переставил
 * уроки или поменял педагога/кабинет, — поэтому отметка «это не ошибка»
 * перестаёт действовать, как только причина исчезла.
 */
export function conflictKey(type: ConflictType, a: string, b: string): string {
  return `${type}:${[a, b].sort().join("|")}`;
}

/**
 * Поиск накладок: педагог в двух уроках одновременно, кабинет занят
 * дважды, класс в двух уроках одновременно.
 *
 * Совмещёнка (пара уроков, связанных mergedWithId) накладкой не считается:
 * это один и тот же урок для двух классов.
 */
export function detectConflicts(ctx: ConflictContext): Conflict[] {
  const fallbackSlotById = new Map(ctx.slots.map((slot) => [slot.id, slot]));
  const lookupSlot = (day: number, slotId: string) =>
    ctx.slotsByDay?.get(day)?.get(slotId) ?? fallbackSlotById.get(slotId);
  const conflicts: Conflict[] = [];
  const lessons = ctx.lessons;

  for (let i = 0; i < lessons.length; i += 1) {
    const a = lessons[i];
    if (!a) continue;
    const slotA = lookupSlot(a.day, a.slotId);
    const rangeA = slotRange(slotA);
    if (!rangeA) continue;

    for (let j = i + 1; j < lessons.length; j += 1) {
      const b = lessons[j];
      if (!b) continue;
      if (a.day !== b.day) continue;
      // Партнёры по совмещёнке — это один урок, а не накладка.
      if (a.mergedWithId && a.mergedWithId === b.id) continue;

      const slotB = lookupSlot(b.day, b.slotId);
      const rangeB = slotRange(slotB);
      if (!rangeB) continue;
      if (!rangesOverlap(rangeA, rangeB)) continue;

      const types: ConflictType[] = [];
      if (a.teacherId && a.teacherId === b.teacherId) types.push("teacher");
      if (a.classroomId && a.classroomId === b.classroomId) types.push("classroom");
      if (a.classGroupId && a.classGroupId === b.classGroupId) types.push("class");

      for (const type of types) {
        const resource = type === "teacher" ? a.teacherId : type === "classroom" ? a.classroomId : a.classGroupId;
        const key = `${conflictKey(type, a.id, b.id)}:${resource}:${a.day}:${[`${a.id}@${rangeA.start}-${rangeA.end}`, `${b.id}@${rangeB.start}-${rangeB.end}`].sort().join("|")}`;
        const classNames = [ctx.classGroups.get(a.classGroupId), ctx.classGroups.get(b.classGroupId)]
          .filter((name): name is string => Boolean(name));
        conflicts.push({
          key,
          type,
          day: a.day,
          slotId: a.slotId,
          start: slotA?.start ?? "",
          end: slotA?.end ?? "",
          lessonIds: [a.id, b.id],
          title: conflictTitle(type),
          detail: conflictDetail(type, ctx, a, b),
          classNames,
        });
      }
    }
  }

  return conflicts;
}

function conflictTitle(type: ConflictType): string {
  switch (type) {
    case "teacher":
      return "Педагог в двух уроках одновременно";
    case "classroom":
      return "Кабинет занят дважды";
    case "class":
      return "Класс в двух уроках одновременно";
  }
}

function conflictDetail(type: ConflictType, ctx: ConflictContext, a: Lesson, b: Lesson): string {
  const teacher = ctx.teachers.get(a.teacherId) ?? "Педагог не назначен";
  const room = ctx.classrooms.get(a.classroomId) ?? "Кабинет не назначен";
  const classA = ctx.classGroups.get(a.classGroupId) ?? "?";
  const classB = ctx.classGroups.get(b.classGroupId) ?? "?";
  const subject = ctx.subjects.get(a.subjectId) ?? "Урок";

  switch (type) {
    case "teacher":
      return `${teacher}: ${classA} (${subject}) и ${classB} (${subject})`;
    case "classroom":
      return `${room}: ${classA} и ${classB}`;
    case "class":
      return `${classA}: два урока подряд в одно время`;
  }
}

/**
 * Конфликты, которые уже помечены завучем как «это не ошибка».
 */
export function partitionConflicts(
  conflicts: Conflict[],
  acknowledged: string[],
): { active: Conflict[]; acknowledged: Conflict[] } {
  const ack = new Set(acknowledged);
  const active: Conflict[] = [];
  const done: Conflict[] = [];
  for (const conflict of conflicts) {
    if (ack.has(conflict.key)) done.push(conflict);
    else active.push(conflict);
  }
  return { active, acknowledged: done };
}
