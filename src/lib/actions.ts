import type {
  BellTemplate,
  Classroom,
  ClassGroup,
  Lesson,
  LessonSlot,
  ScheduleState,
  ShiftBellConfig,
  Subject,
  Teacher,
} from "../types.ts";
import { ensureTemplates } from "./templates.ts";
import { getClassroomFloor, sortClassroomsNaturally } from "./dictionaries.ts";
import {
  classDayKey,
  clearLessonsForDay,
  copyClassToClass,
  copyParallelToParallel,
  ensureShiftHasPosition,
  getLastOccupiedPosition,
  getVisibleSlotCountForClassDay,
  pruneUnusedTrailingSlots,
  resolveTargetClassesForScope,
  type SlotScope,
} from "./classSlots.ts";
import { migrateScheduleState } from "../../shared/migrate.mjs";

export type ScheduleAction =
  | { type: "lesson/add"; lesson: Lesson }
  | { type: "lesson/update"; id: string; patch: Partial<Lesson> }
  | { type: "lesson/remove"; id: string }
  | { type: "lesson/apply"; changes: Assignment[] }
  | { type: "lesson/merge"; id: string; partnerClassId: string }
  | { type: "lesson/unmerge"; id: string }
  | { type: "teacher/add"; teacher: Teacher }
  | { type: "teacher/update"; id: string; patch: Partial<Teacher> }
  | { type: "teacher/remove"; id: string }
  | { type: "classroom/add"; classroom: Classroom }
  | { type: "classroom/update"; id: string; patch: Partial<Classroom> }
  | { type: "classroom/remove"; id: string }
  | { type: "subject/add"; subject: Subject }
  | { type: "subject/update"; id: string; patch: Partial<Subject> }
  | { type: "subject/remove"; id: string }
  | { type: "classGroup/add"; classGroup: ClassGroup }
  | { type: "classGroup/update"; id: string; patch: Partial<ClassGroup> }
  | { type: "classGroup/remove"; id: string }
  | { type: "slot/add"; shiftId: string; start: string; end: string }
  | { type: "slot/update"; id: string; patch: Partial<{ position: number; start: string; end: string; label?: string; manual?: boolean; manualBreakAfter?: number }> }
  | { type: "slot/remove"; id: string }
  | { type: "bells/replaceShiftSlots"; shiftId: string; slots: LessonSlot[]; config?: ShiftBellConfig }
  | { type: "template/upsert"; template: BellTemplate }
  | { type: "template/remove"; id: string }
  | { type: "template/assignDay"; day: number; templateId: string }
  | { type: "template/assignDays"; days: number[]; templateId: string }
  | { type: "template/assignGrade"; grade: string; templateId: string }
  | { type: "template/assignClass"; classGroupId: string; templateId: string }
  | { type: "template/applyAsBase"; templateId: string }
  | { type: "classSlots/adjust"; classGroupId: string; day: number; delta: number; scope: SlotScope }
  | { type: "classSlots/set"; classGroupId: string; day: number; count: number; scope: SlotScope }
  | { type: "day/copyLessons"; fromDay: number; toDay: number; shiftId?: string }
  | { type: "class/copyLessons"; fromClassId: string; toClassId: string; day?: number }
  | { type: "parallel/copyLessons"; fromGrade: string; toGrade: string; day?: number }
  | { type: "day/clearLessons"; day: number; classIds: string[] }
  | { type: "meta/update"; patch: Partial<ScheduleState["meta"]> }
  | { type: "schoolDays/update"; days: number }
  | { type: "activeDays/update"; activeDays: number[] }
  | { type: "ack/toggle"; key: string }
  | { type: "state/replace"; state: ScheduleState };

/** Новое положение урока на доске. */
export interface Assignment {
  lessonId: string;
  classGroupId: string;
  slotId: string;
  day: number;
}

const HISTORY_LIMIT = 80;

function clone(state: ScheduleState): ScheduleState {
  return structuredClone(state);
}

/** Ключ ячейки доски: день + слот + класс. */
export function cellKey(day: number, slotId: string, classGroupId: string): string {
  return `${day}|${slotId}|${classGroupId}`;
}

function applyAction(state: ScheduleState, action: ScheduleAction): ScheduleState {
  const next = clone(state);

  switch (action.type) {
    case "lesson/add": {
      next.lessons.push(action.lesson);
      return next;
    }

    case "lesson/update": {
      const lesson = next.lessons.find((l) => l.id === action.id);
      if (!lesson) return state;
      Object.assign(lesson, action.patch);
      // Партнёр по совмещёнке всегда остаётся синхронным по содержанию.
      if (lesson.mergedWithId) {
        const partner = next.lessons.find((l) => l.id === lesson.mergedWithId);
        if (partner) {
          partner.subjectId = lesson.subjectId;
          partner.teacherId = lesson.teacherId;
          partner.classroomId = lesson.classroomId;
          partner.note = lesson.note;
          partner.cancelledDates = lesson.cancelledDates;
          partner.overrides = lesson.overrides;
          partner.day = lesson.day;
          partner.slotId = lesson.slotId;
        }
      }
      return next;
    }

    case "lesson/remove": {
      const lesson = state.lessons.find((l) => l.id === action.id);
      next.lessons = next.lessons.filter((l) => l.id !== action.id);
      if (lesson?.mergedWithId) {
        next.lessons = next.lessons.filter((l) => l.id !== lesson.mergedWithId);
      }
      // Если удаляемый урок был партнёром — разводим оставшегося.
      for (const l of next.lessons) {
        if (l.mergedWithId === action.id) l.mergedWithId = null;
      }
      return next;
    }

    case "lesson/apply": {
      for (const change of action.changes) {
        const lesson = next.lessons.find((l) => l.id === change.lessonId);
        if (!lesson) continue;
        lesson.classGroupId = change.classGroupId;
        lesson.slotId = change.slotId;
        lesson.day = change.day;
      }
      return next;
    }

    case "lesson/merge": {
      const lesson = next.lessons.find((l) => l.id === action.id);
      const ownClass = next.classGroups.find(c => c.id === lesson?.classGroupId);
      const partnerClass = next.classGroups.find(c => c.id === action.partnerClassId);
      if (!lesson || lesson.mergedWithId || !ownClass || !partnerClass || ownClass.id === partnerClass.id || ownClass.shiftId !== partnerClass.shiftId) return state;
      const occupied = next.lessons.find(l => l.classGroupId === partnerClass.id && l.day === lesson.day && l.slotId === lesson.slotId);
      if (occupied?.mergedWithId) return state;
      const partnerId = occupied?.id ?? `lesson_merged_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      lesson.mergedWithId = partnerId;
      const shared = { subjectId: lesson.subjectId, teacherId: lesson.teacherId, classroomId: lesson.classroomId, note: lesson.note, cancelledDates: lesson.cancelledDates, overrides: lesson.overrides, mergedWithId: lesson.id };
      if (occupied) Object.assign(occupied, shared);
      else next.lessons.push({ id: partnerId, classGroupId: partnerClass.id, day: lesson.day, slotId: lesson.slotId, ...shared });
      return next;
    }

    case "lesson/unmerge": {
      const lesson = next.lessons.find((l) => l.id === action.id);
      if (!lesson || !lesson.mergedWithId) return state;
      const partner = next.lessons.find(l => l.id === lesson.mergedWithId);
      lesson.mergedWithId = null;
      if (partner?.mergedWithId === lesson.id) partner.mergedWithId = null;
      return next;
    }

    case "teacher/add": {
      next.teachers.push(action.teacher);
      return next;
    }

    case "teacher/update": {
      const teacher = next.teachers.find((t) => t.id === action.id);
      if (!teacher) return state;
      Object.assign(teacher, action.patch);
      return next;
    }

    case "teacher/remove": {
      next.teachers = next.teachers.filter((t) => t.id !== action.id);
      for (const subject of next.subjects) {
        if (subject.defaultTeacherId === action.id) subject.defaultTeacherId = undefined;
      }
      for (const lesson of next.lessons) {
        if (lesson.teacherId === action.id) lesson.teacherId = "";
        if (lesson.overrides) for (const item of Object.values(lesson.overrides)) if (item.teacherId === action.id) item.teacherId = "";
      }
      return next;
    }

    case "classroom/add": {
      const floor = action.classroom.floor ?? (getClassroomFloor(action.classroom) || undefined);
      next.classrooms.push({ ...action.classroom, ...(floor ? { floor } : {}) });
      next.classrooms = sortClassroomsNaturally(next.classrooms);
      return next;
    }

    case "classroom/update": {
      const classroom = next.classrooms.find((c) => c.id === action.id);
      if (!classroom) return state;
      Object.assign(classroom, action.patch);
      next.classrooms = sortClassroomsNaturally(next.classrooms);
      return next;
    }

    case "classroom/remove": {
      next.classrooms = next.classrooms.filter((c) => c.id !== action.id);
      for (const teacher of next.teachers) {
        if (teacher.defaultClassroomId === action.id) teacher.defaultClassroomId = undefined;
      }
      for (const lesson of next.lessons) {
        if (lesson.classroomId === action.id) lesson.classroomId = "";
        if (lesson.overrides) for (const item of Object.values(lesson.overrides)) if (item.classroomId === action.id) item.classroomId = "";
      }
      return next;
    }

    case "subject/add": {
      next.subjects.push(action.subject);
      return next;
    }

    case "subject/update": {
      const subject = next.subjects.find((s) => s.id === action.id);
      if (!subject) return state;
      Object.assign(subject, action.patch);
      return next;
    }

    case "subject/remove": {
      next.subjects = next.subjects.filter((s) => s.id !== action.id);
      for (const teacher of next.teachers) teacher.subjects = teacher.subjects.filter(id => id !== action.id);
      for (const lesson of next.lessons) {
        if (lesson.subjectId === action.id) lesson.subjectId = "";
        if (lesson.overrides) for (const item of Object.values(lesson.overrides)) if (item.subjectId === action.id) item.subjectId = "";
      }
      return next;
    }

    case "classGroup/add": {
      next.classGroups.push(action.classGroup);
      return next;
    }

    case "classGroup/update": {
      const classGroup = next.classGroups.find((c) => c.id === action.id);
      if (!classGroup) return state;
      if (action.patch.shiftId && action.patch.shiftId !== classGroup.shiftId && next.lessons.some(l => l.classGroupId === classGroup.id)) return state;
      Object.assign(classGroup, action.patch);
      return next;
    }

    case "classGroup/remove": {
      next.classGroups = next.classGroups.filter((c) => c.id !== action.id);
      next.lessons = next.lessons.filter((l) => l.classGroupId !== action.id);
      for (const lesson of next.lessons) {
        if (lesson.mergedWithId) {
          const partner = next.lessons.find((l) => l.id === lesson.mergedWithId);
          if (!partner) lesson.mergedWithId = null;
        }
      }
      return next;
    }

    case "slot/add": {
      const shiftSlots = next.slots.filter((s) => s.shiftId === action.shiftId);
      const position =
        shiftSlots.reduce((max, s) => Math.max(max, s.position), 0) + 1;
      next.slots.push({
        id: `slot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        shiftId: action.shiftId,
        position,
        start: action.start,
        end: action.end,
      });
      return next;
    }

    case "slot/update": {
      const slot = next.slots.find((s) => s.id === action.id);
      if (!slot) return state;
      Object.assign(slot, action.patch);
      return next;
    }

    case "slot/remove": {
      next.slots = next.slots.filter((s) => s.id !== action.id);
      next.lessons = next.lessons.filter((l) => l.slotId !== action.id);
      return next;
    }

    case "bells/replaceShiftSlots": {
      const otherSlots = next.slots.filter((s) => s.shiftId !== action.shiftId);
      next.slots = [...otherSlots, ...action.slots];
      if (action.config) {
        next.bellConfigs = { ...(next.bellConfigs ?? {}), [action.shiftId]: structuredClone(action.config) };
      }
      const validIds = new Set(next.slots.map((s) => s.id));
      const removedLessons = new Set(next.lessons.filter((l) => !validIds.has(l.slotId)).map((l) => l.id));
      if (removedLessons.size > 0) {
        next.lessons = next.lessons.filter((l) => !removedLessons.has(l.id));
        for (const l of next.lessons) {
          if (l.mergedWithId && removedLessons.has(l.mergedWithId)) l.mergedWithId = null;
        }
      }
      return next;
    }

    case "template/upsert": {
      const list = ensureTemplates(next).map((t) => structuredClone(t));
      const idx = list.findIndex((t) => t.id === action.template.id);
      if (idx >= 0) list[idx] = structuredClone(action.template);
      else list.push(structuredClone(action.template));
      next.templates = list;
      return next;
    }

    case "template/remove": {
      const list = ensureTemplates(next).filter((t) => t.id !== action.id);
      if (list.length === 0) return state;
      next.templates = list;
      const fallback = list[0]!.id;
      if (next.dayTemplates) {
        for (const [d, tid] of Object.entries(next.dayTemplates)) {
          if (tid === action.id) next.dayTemplates[d] = fallback;
        }
      }
      if (next.gradeTemplates) {
        for (const [g, tid] of Object.entries(next.gradeTemplates)) {
          if (tid === action.id) delete next.gradeTemplates[g];
        }
      }
      if (next.classTemplates) {
        for (const [cid, tid] of Object.entries(next.classTemplates)) {
          if (tid === action.id) delete next.classTemplates[cid];
        }
      }
      return next;
    }

    case "template/assignDay": {
      if (!next.templates || next.templates.length === 0) {
        next.templates = ensureTemplates(next);
      }
      next.dayTemplates = { ...(next.dayTemplates ?? {}) };
      if (!action.templateId) {
        delete next.dayTemplates[String(action.day)];
      } else {
        next.dayTemplates[String(action.day)] = action.templateId;
      }
      return next;
    }

    case "template/assignDays": {
      if (!next.templates || next.templates.length === 0) {
        next.templates = ensureTemplates(next);
      }
      next.dayTemplates = { ...(next.dayTemplates ?? {}) };
      for (const d of action.days) {
        if (!action.templateId) delete next.dayTemplates[String(d)];
        else next.dayTemplates[String(d)] = action.templateId;
      }
      return next;
    }

    case "template/assignGrade": {
      if (!next.templates || next.templates.length === 0) {
        next.templates = ensureTemplates(next);
      }
      next.gradeTemplates = { ...(next.gradeTemplates ?? {}) };
      if (!action.templateId) delete next.gradeTemplates[action.grade];
      else next.gradeTemplates[action.grade] = action.templateId;
      return next;
    }

    case "template/assignClass": {
      if (!next.templates || next.templates.length === 0) {
        next.templates = ensureTemplates(next);
      }
      next.classTemplates = { ...(next.classTemplates ?? {}) };
      if (!action.templateId) delete next.classTemplates[action.classGroupId];
      else next.classTemplates[action.classGroupId] = action.templateId;
      return next;
    }

    case "template/applyAsBase": {
      const list = ensureTemplates(next);
      const chosen = list.find((t) => t.id === action.templateId);
      if (!chosen) return state;
      next.templates = list;
      if (chosen.shiftConfigs) {
        next.bellConfigs = structuredClone(chosen.shiftConfigs);
      }
      // Обновляем базовые state.slots с сохранением идентификаторов существующих слотов, чтобы не потерять уроки.
      const existingByKey = new Map(next.slots.map((s) => [`${s.shiftId}|${s.position}`, s]));
      const updatedSlots = chosen.slots.map((s) => {
        const prev = existingByKey.get(`${s.shiftId}|${s.position}`);
        return {
          id: prev?.id ?? s.id,
          shiftId: s.shiftId,
          position: s.position,
          start: s.start,
          end: s.end,
          label: s.label,
          manual: s.manual,
          manualBreakAfter: s.manualBreakAfter,
        };
      });
      const validIds = new Set(updatedSlots.map((s) => s.id));
      next.slots = updatedSlots;
      next.lessons = next.lessons.filter((l) => validIds.has(l.slotId));
      return next;
    }

    case "classSlots/adjust": {
      const targets = resolveTargetClassesForScope(next, action.classGroupId, action.scope);
      if (targets.length === 0) return state;
      const shiftId = targets[0]!.shiftId;
      next.classDaySlotCounts = { ...(next.classDaySlotCounts ?? {}) };
      let maxRequested = 0;

      for (const cg of targets) {
        const shiftSlots = next.slots
          .filter((s) => s.shiftId === cg.shiftId)
          .sort((a, b) => a.position - b.position);
        const current = getVisibleSlotCountForClassDay({
          state: next,
          classGroupId: cg.id,
          day: action.day,
          shiftSlots,
        });
        const minAllowed = Math.max(0, getLastOccupiedPosition(next, cg.id, action.day, shiftSlots));
        const desired = Math.min(20, Math.max(minAllowed, current + action.delta));
        next.classDaySlotCounts[classDayKey(cg.id, action.day)] = desired;
        if (desired > maxRequested) maxRequested = desired;
      }

      if (maxRequested > 0) {
        ensureShiftHasPosition(next, shiftId, maxRequested);
      }
      pruneUnusedTrailingSlots(next, shiftId, 6);
      return next;
    }

    case "classSlots/set": {
      const targets = resolveTargetClassesForScope(next, action.classGroupId, action.scope);
      if (targets.length === 0) return state;
      const shiftId = targets[0]!.shiftId;
      next.classDaySlotCounts = { ...(next.classDaySlotCounts ?? {}) };
      let maxRequested = 0;

      for (const cg of targets) {
        const shiftSlots = next.slots
          .filter((s) => s.shiftId === cg.shiftId)
          .sort((a, b) => a.position - b.position);
        const minAllowed = Math.max(0, getLastOccupiedPosition(next, cg.id, action.day, shiftSlots));
        const desired = Math.min(20, Math.max(minAllowed, action.count));
        next.classDaySlotCounts[classDayKey(cg.id, action.day)] = desired;
        if (desired > maxRequested) maxRequested = desired;
      }

      if (maxRequested > 0) {
        ensureShiftHasPosition(next, shiftId, maxRequested);
      }
      pruneUnusedTrailingSlots(next, shiftId, 6);
      return next;
    }

    case "class/copyLessons": {
      return copyClassToClass({
        state: next,
        fromClassId: action.fromClassId,
        toClassId: action.toClassId,
        day: action.day,
      });
    }

    case "parallel/copyLessons": {
      return copyParallelToParallel({
        state: next,
        fromGrade: action.fromGrade,
        toGrade: action.toGrade,
        day: action.day,
      }).next;
    }

    case "day/clearLessons": {
      return clearLessonsForDay({
        state: next,
        day: action.day,
        classIds: action.classIds,
      });
    }

    case "day/copyLessons": {
      if (action.fromDay === action.toDay) return state;
      const allowedClasses = action.shiftId
        ? new Set(next.classGroups.filter((c) => c.shiftId === action.shiftId).map((c) => c.id))
        : new Set(next.classGroups.map((c) => c.id));
      // Удаляем старые уроки целевого дня для выбранных классов (и чистим их разорванные совмещёнки)
      const removedIds = new Set(
        next.lessons
          .filter((l) => l.day === action.toDay && allowedClasses.has(l.classGroupId))
          .map((l) => l.id),
      );
      next.lessons = next.lessons.filter((l) => !removedIds.has(l.id));
      for (const l of next.lessons) {
        if (l.mergedWithId && removedIds.has(l.mergedWithId)) l.mergedWithId = null;
      }

      const sourceLessons = next.lessons.filter(
        (l) => l.day === action.fromDay && allowedClasses.has(l.classGroupId),
      );
      const idMap = new Map<string, string>();
      for (const src of sourceLessons) {
        idMap.set(
          src.id,
          `lesson_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        );
      }
      for (const src of sourceLessons) {
        const newId = idMap.get(src.id)!;
        const partnerNewId = src.mergedWithId ? (idMap.get(src.mergedWithId) ?? null) : null;
        next.lessons.push({
          id: newId,
          classGroupId: src.classGroupId,
          day: action.toDay,
          slotId: src.slotId,
          subjectId: src.subjectId,
          teacherId: src.teacherId,
          classroomId: src.classroomId,
          note: src.note,
          mergedWithId: partnerNewId,
        });
      }
      return next;
    }

    case "meta/update": {
      Object.assign(next.meta, action.patch);
      return next;
    }

    case "schoolDays/update": {
      const n = Math.max(5, Math.min(7, action.days));
      next.schoolDays = n;
      next.activeDays = Array.from({ length: n }, (_, i) => i);
      return next;
    }

    case "activeDays/update": {
      const clean = Array.from(
        new Set(action.activeDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ).sort((a, b) => a - b);
      if (clean.length === 0) return state;
      next.activeDays = clean;
      if (clean.length === 5 && clean.every((d, i) => d === i)) next.schoolDays = 5;
      else if (clean.length === 6 && clean.every((d, i) => d === i)) next.schoolDays = 6;
      else if (clean.length === 7) next.schoolDays = 7;
      return next;
    }

    case "ack/toggle": {
      const index = next.acknowledged.indexOf(action.key);
      if (index >= 0) next.acknowledged.splice(index, 1);
      else next.acknowledged.push(action.key);
      return next;
    }

    case "state/replace":
      return migrateScheduleState(clone(action.state)) as ScheduleState;

    default:
      return state;
  }
}

export interface History {
  past: ScheduleState[];
  present: ScheduleState;
  future: ScheduleState[];
}

export function scheduleReducer(history: History, action: ScheduleAction | { type: "undo" } | { type: "redo" } | { type: "history/reset"; state: ScheduleState }): History {
  if (action.type === "history/reset") return { past: [], present: clone(action.state), future: [] };
  if (action.type === "undo") {
    const previous = history.past[history.past.length - 1];
    if (!previous) return history;
    return {
      past: history.past.slice(0, -1),
      present: previous,
      future: [history.present, ...history.future].slice(0, HISTORY_LIMIT),
    };
  }
  if (action.type === "redo") {
    const [next, ...rest] = history.future;
    if (!next) return history;
    return {
      past: [...history.past, history.present].slice(-HISTORY_LIMIT),
      present: next,
      future: rest,
    };
  }

  const next = applyAction(history.present, action);
  if (next === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}
