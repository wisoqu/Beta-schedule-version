import { formatTime, parseTime, rangesOverlap } from "./time.ts";
import { makeId } from "./ids.ts";
import type { BellTemplate, LessonSlot, ScheduleState, ShiftBellConfig } from "../types.ts";

export const ALL_DAYS = [
  { index: 0, short: "Пн", full: "Понедельник" },
  { index: 1, short: "Вт", full: "Вторник" },
  { index: 2, short: "Ср", full: "Среда" },
  { index: 3, short: "Чт", full: "Четверг" },
  { index: 4, short: "Пт", full: "Пятница" },
  { index: 5, short: "Сб", full: "Суббота" },
  { index: 6, short: "Вс", full: "Воскресенье" },
] as const;

export const TEMPLATE_COLOR_PALETTE: Record<
  string,
  {
    label: string;
    badge: string;
    dot: string;
    barLesson: string;
    barBreak: string;
    border: string;
  }
> = {
  sky: {
    label: "Небесный",
    badge: "bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800",
    dot: "bg-sky-500",
    barLesson: "bg-sky-500 dark:bg-sky-400",
    barBreak: "bg-sky-200 dark:bg-sky-900",
    border: "border-sky-500",
  },
  indigo: {
    label: "Индиго",
    badge: "bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800",
    dot: "bg-indigo-500",
    barLesson: "bg-indigo-500 dark:bg-indigo-400",
    barBreak: "bg-indigo-200 dark:bg-indigo-900",
    border: "border-indigo-500",
  },
  amber: {
    label: "Янтарный",
    badge: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    dot: "bg-amber-500",
    barLesson: "bg-amber-500 dark:bg-amber-400",
    barBreak: "bg-amber-200 dark:bg-amber-900",
    border: "border-amber-500",
  },
  emerald: {
    label: "Изумрудный",
    badge: "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    dot: "bg-emerald-500",
    barLesson: "bg-emerald-500 dark:bg-emerald-400",
    barBreak: "bg-emerald-200 dark:bg-emerald-900",
    border: "border-emerald-500",
  },
  rose: {
    label: "Коралловый",
    badge: "bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
    dot: "bg-rose-500",
    barLesson: "bg-rose-500 dark:bg-rose-400",
    barBreak: "bg-rose-200 dark:bg-rose-900",
    border: "border-rose-500",
  },
  violet: {
    label: "Фиолетовый",
    badge: "bg-violet-100 text-violet-900 border-violet-300 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-800",
    dot: "bg-violet-500",
    barLesson: "bg-violet-500 dark:bg-violet-400",
    barBreak: "bg-violet-200 dark:bg-violet-900",
    border: "border-violet-500",
  },
};

export function getTemplateColorStyle(color?: string) {
  return TEMPLATE_COLOR_PALETTE[color ?? "sky"] ?? TEMPLATE_COLOR_PALETTE.sky!;
}

/**
 * Возвращает отсортированный список активных учебных дней (0..6, Пн..Вс).
 */
export function getActiveDays(state: Pick<ScheduleState, "activeDays" | "schoolDays">): number[] {
  if (Array.isArray(state.activeDays) && state.activeDays.length > 0) {
    const clean = Array.from(
      new Set(state.activeDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
    ).sort((a, b) => a - b);
    if (clean.length > 0) return clean;
  }
  const n = Math.max(5, Math.min(7, state.schoolDays || 5));
  return Array.from({ length: n }, (_, i) => i);
}

/**
 * Извлекает параллель из названия класса (например "5А" -> "5", "11Б" -> "11").
 */
export function extractClassGrade(className: string): string {
  const m = className.trim().match(/^(\d{1,2})/);
  return m ? m[1]! : "";
}

/**
 * Базовый конфиг звонков смены по умолчанию.
 */
export function defaultShiftBellConfig(shiftIndex: number, currentSlots: LessonSlot[] = []): ShiftBellConfig {
  const sorted = [...currentSlots].sort((a, b) => a.position - b.position);
  const firstStart = sorted[0]?.start ?? (shiftIndex === 0 ? "08:30" : "13:15");
  return {
    startTime: firstStart,
    lessonDuration: 45,
    breakDuration: 10,
    lessonsCount: Math.max(1, sorted.length || (shiftIndex === 0 ? 7 : 6)),
    longBreaks:
      shiftIndex === 0
        ? [
            { afterPosition: 2, durationMinutes: 15 },
            { afterPosition: 3, durationMinutes: 15 },
          ]
        : [],
  };
}

/**
 * Вычисляет глобальное время слота (если бы он НЕ был изменён вручную) на основе ShiftBellConfig.
 */
export function computeFormulaSlotTimes(config: ShiftBellConfig): Array<{
  position: number;
  start: string;
  end: string;
  breakAfter: number;
}> {
  const longMap = new Map<number, number>();
  for (const lb of config.longBreaks) {
    longMap.set(lb.afterPosition, lb.durationMinutes);
  }
  let cursor = parseTime(config.startTime);
  const result: Array<{ position: number; start: string; end: string; breakAfter: number }> = [];
  for (let pos = 1; pos <= config.lessonsCount; pos += 1) {
    const start = formatTime(cursor);
    const end = formatTime(cursor + config.lessonDuration);
    const breakAfter = longMap.get(pos) ?? config.breakDuration;
    result.push({ position: pos, start, end, breakAfter });
    cursor += config.lessonDuration + breakAfter;
  }
  return result;
}

/**
 * Пересчитывает слоты смены по двухуровневым правилам (Этап 2.2):
 * - Количество строк в смене приводится ровно к `config.lessonsCount` (Этап 4).
 * - Слоты с `manual === true` сохраняют свои `start`/`end`, а следующие неручные слоты
 *   отталкиваются от конца предыдущего слота + перемены (`manualBreakAfter` либо длинной/обычной перемены).
 * - Если `preserveSlotIds` передан (например `state.slots`), сохраняет существующие `id` слотов по `position`.
 */
export function recalculateShiftSlots(params: {
  shiftId: string;
  config: ShiftBellConfig;
  existingSlots: LessonSlot[];
  preserveSlotIds?: LessonSlot[];
  forceResetManual?: boolean;
}): LessonSlot[] {
  const { shiftId, config, existingSlots, preserveSlotIds = [], forceResetManual = false } = params;
  const byPos = new Map<number, LessonSlot>();
  for (const s of existingSlots) {
    if (s.shiftId === shiftId) byPos.set(s.position, s);
  }
  const idByPos = new Map<number, string>();
  for (const s of preserveSlotIds) {
    if (s.shiftId === shiftId) idByPos.set(s.position, s.id);
  }

  const longMap = new Map<number, number>();
  for (const lb of config.longBreaks) {
    longMap.set(lb.afterPosition, lb.durationMinutes);
  }

  let cursor = parseTime(config.startTime);
  const nextSlots: LessonSlot[] = [];

  for (let pos = 1; pos <= config.lessonsCount; pos += 1) {
    const prev = byPos.get(pos);
    const id = prev?.id ?? idByPos.get(pos) ?? makeId("slot");
    const isManual = !forceResetManual && Boolean(prev?.manual);

    let startStr: string;
    let endStr: string;

    if (isManual && prev) {
      startStr = prev.start;
      endStr = prev.end;
      cursor = parseTime(prev.end);
    } else {
      startStr = formatTime(cursor);
      endStr = formatTime(cursor + config.lessonDuration);
      cursor += config.lessonDuration;
    }

    const breakMin =
      !forceResetManual && prev?.manualBreakAfter !== undefined
        ? prev.manualBreakAfter
        : (longMap.get(pos) ?? config.breakDuration);

    cursor += breakMin;

    nextSlots.push({
      id,
      shiftId,
      position: pos,
      start: startStr,
      end: endStr,
      ...(prev?.label ? { label: prev.label } : {}),
      ...(isManual ? { manual: true } : {}),
      ...(!forceResetManual && prev?.manualBreakAfter !== undefined
        ? { manualBreakAfter: prev.manualBreakAfter }
        : {}),
    });
  }

  return nextSlots;
}

/**
 * Сбрасывает один конкретный слот смены к глобальной формуле (снимает флаг `manual` и `manualBreakAfter`)
 * и пересчитывает смену с сохранением остальных ручных правок.
 */
export function resetSingleSlotToGlobal(params: {
  shiftId: string;
  position: number;
  config: ShiftBellConfig;
  slots: LessonSlot[];
}): LessonSlot[] {
  const { shiftId, position, config, slots } = params;
  const cleaned = slots.map((s) =>
    s.shiftId === shiftId && s.position === position
      ? { ...s, manual: undefined, manualBreakAfter: undefined }
      : s,
  );
  const otherShifts = cleaned.filter((s) => s.shiftId !== shiftId);
  const recalculated = recalculateShiftSlots({
    shiftId,
    config,
    existingSlots: cleaned.filter((s) => s.shiftId === shiftId),
  });
  return [...otherShifts, ...recalculated];
}

/**
 * Изменение времени конкретного урока с опциональным каскадным сдвигом всех следующих уроков смены (Этап 4).
 * Изменённый урок помечается `manual: true`.
 */
export function updateSlotWithCascade(params: {
  slots: LessonSlot[];
  shiftId: string;
  position: number;
  patch: { start?: string; end?: string; label?: string; manualBreakAfter?: number };
  cascade: boolean;
}): LessonSlot[] {
  const { slots, shiftId, position, patch, cascade } = params;
  const otherShifts = slots.filter((s) => s.shiftId !== shiftId);
  const group = slots
    .filter((s) => s.shiftId === shiftId)
    .sort((a, b) => a.position - b.position)
    .map((s) => ({ ...s }));

  const idx = group.findIndex((s) => s.position === position);
  if (idx < 0) return slots;

  const target = group[idx]!;
  const oldStartMin = parseTime(target.start);
  const oldEndMin = parseTime(target.end);
  const oldDuration = Math.max(5, oldEndMin - oldStartMin);

  if (patch.label !== undefined) {
    target.label = patch.label || undefined;
  }

  let deltaAfter = 0;

  if (patch.start !== undefined && patch.end === undefined) {
    const newStartMin = parseTime(patch.start);
    target.start = patch.start;
    if (cascade) {
      // При каскаде сохраняем длительность самого урока и двигаем конец и следующие уроки
      const newEndMin = newStartMin + oldDuration;
      target.end = formatTime(newEndMin);
      deltaAfter = newEndMin - oldEndMin;
    } else if (newStartMin >= oldEndMin) {
      target.end = formatTime(newStartMin + oldDuration);
    }
    target.manual = true;
  } else if (patch.end !== undefined) {
    const newEndMin = parseTime(patch.end);
    target.end = patch.end;
    deltaAfter = newEndMin - oldEndMin;
    target.manual = true;
  }

  if (patch.manualBreakAfter !== undefined) {
    const nextSlot = group[idx + 1];
    const currentBreak = nextSlot ? Math.max(0, parseTime(nextSlot.start) - parseTime(target.end)) : 10;
    target.manualBreakAfter = patch.manualBreakAfter;
    target.manual = true;
    deltaAfter += patch.manualBreakAfter - currentBreak;
  }

  if (cascade && deltaAfter !== 0) {
    for (let i = idx + 1; i < group.length; i += 1) {
      const sl = group[i]!;
      const sMin = Math.max(0, parseTime(sl.start) + deltaAfter);
      const eMin = Math.max(sMin + 5, parseTime(sl.end) + deltaAfter);
      sl.start = formatTime(sMin);
      sl.end = formatTime(eMin);
    }
  }

  return [...otherShifts, ...group];
}

export interface BellValidationIssue {
  severity: "error" | "warning";
  shiftId?: string;
  position?: number;
  message: string;
}

/**
 * Живая валидация звонков (Этап 2.2):
 * - ОШИБКА: некорректный формат ЧЧ:ММ или конец урока раньше/равен началу (`end <= start`).
 * - ОШИБКА: наложение или нарушение порядка звонков внутри одной смены.
 * - ПРЕДУПРЕЖДЕНИЕ (не ошибка!): пересечение уроков 1-й и 2-й смены по времени.
 */
export function validateBellSchedule(
  slots: LessonSlot[],
  shifts: Array<{ id: string; name: string }>,
): BellValidationIssue[] {
  const issues: BellValidationIssue[] = [];
  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  const shiftNameById = new Map(shifts.map((s) => [s.id, s.name]));

  for (const s of slots) {
    const shName = shiftNameById.get(s.shiftId) ?? s.shiftId;
    if (!timeRegex.test(s.start) || !timeRegex.test(s.end)) {
      issues.push({
        severity: "error",
        shiftId: s.shiftId,
        position: s.position,
        message: `${shName}, ${s.position} урок: укажите время в формате ЧЧ:ММ.`,
      });
      continue;
    }
    if (parseTime(s.end) <= parseTime(s.start)) {
      issues.push({
        severity: "error",
        shiftId: s.shiftId,
        position: s.position,
        message: `${shName}, ${s.position} урок (${s.start}–${s.end}): конец урока должен быть позже начала.`,
      });
    }
  }

  // Наложения внутри одной смены
  for (const shift of shifts) {
    const group = slots
      .filter((s) => s.shiftId === shift.id && timeRegex.test(s.start) && timeRegex.test(s.end))
      .sort((a, b) => a.position - b.position);

    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i]!;
        const b = group[j]!;
        const rA = { start: parseTime(a.start), end: parseTime(a.end) };
        const rB = { start: parseTime(b.start), end: parseTime(b.end) };
        if (rangesOverlap(rA, rB)) {
          issues.push({
            severity: "error",
            shiftId: shift.id,
            position: b.position,
            message: `${shift.name}: наложение звонков ${a.position}-го (${a.start}–${a.end}) и ${b.position}-го (${b.start}–${b.end}) уроков.`,
          });
        } else if (rB.start < rA.end) {
          issues.push({
            severity: "error",
            shiftId: shift.id,
            position: b.position,
            message: `${shift.name}: ${b.position}-й урок начинается раньше окончания ${a.position}-го.`,
          });
        }
      }
    }
  }

  // Пересечение 1-й и 2-й смены — предупреждение (не блокирует сохранение!)
  if (shifts.length >= 2) {
    const s1 = shifts[0]!;
    const s2 = shifts[1]!;
    const g1 = slots.filter((s) => s.shiftId === s1.id && timeRegex.test(s.start) && timeRegex.test(s.end));
    const g2 = slots.filter((s) => s.shiftId === s2.id && timeRegex.test(s.start) && timeRegex.test(s.end));
    const overlaps: string[] = [];
    for (const a of g1) {
      for (const b of g2) {
        if (
          rangesOverlap(
            { start: parseTime(a.start), end: parseTime(a.end) },
            { start: parseTime(b.start), end: parseTime(b.end) },
          )
        ) {
          overlaps.push(`${a.position} ур. 1 см. ↔ ${b.position} ур. 2 см. (${b.start}–${a.end})`);
        }
      }
    }
    if (overlaps.length > 0) {
      issues.push({
        severity: "warning",
        message: `Пересечение 1-й и 2-й смены (${overlaps.slice(0, 3).join(", ")}${
          overlaps.length > 3 ? ` и ещё ${overlaps.length - 3}` : ""
        }) — допустимо, общие кабинеты и учителя будут проверяться на накладки.`,
      });
    }
  }

  return issues;
}

/**
 * Маска ввода ЧЧ:ММ: превращает произвольный ввод цифр в аккуратную строку времени.
 */
export function formatTimeMaskInput(raw: string): string {
  const cleaned = raw.replace(/[^\d:]/g, "");
  if (cleaned.includes(":")) {
    const [hPart = "", mPart = ""] = cleaned.split(":");
    return `${hPart.slice(0, 2)}:${mPart.slice(0, 2)}`;
  }
  const digits = cleaned.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

/**
 * Нормализация при потере фокуса (например "8:5" -> "08:05", "930" -> "09:30").
 */
export function normalizeTimeMaskOnBlur(raw: string, fallback = "08:30"): string {
  const digits = raw.replace(/\D/g, "");
  let h = 0;
  let m = 0;
  if (raw.includes(":")) {
    const [hp, mp] = raw.split(":");
    h = Number.parseInt(hp || "0", 10);
    m = Number.parseInt(mp || "0", 10);
  } else if (digits.length === 3) {
    h = Number.parseInt(digits.slice(0, 1), 10);
    m = Number.parseInt(digits.slice(1, 3), 10);
  } else if (digits.length >= 4) {
    h = Number.parseInt(digits.slice(0, 2), 10);
    m = Number.parseInt(digits.slice(2, 4), 10);
  } else {
    return fallback;
  }
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallback;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Разрешение приоритета настроек звонков (Этап 2.2):
 * глобальные (state.slots) → шаблон дня (dayTemplates) → смена → параллель (gradeTemplates) → класс (classTemplates).
 */
export function resolveTemplateForContext(
  state: ScheduleState,
  templates: BellTemplate[],
  day: number,
  classGroupId?: string,
): BellTemplate | null {
  const byId = new Map(templates.map((t) => [t.id, t]));
  if (classGroupId) {
    const classOverrideId = state.classTemplates?.[classGroupId];
    if (classOverrideId && byId.has(classOverrideId)) {
      return byId.get(classOverrideId)!;
    }
    const cg = state.classGroups.find((c) => c.id === classGroupId);
    if (cg) {
      const grade = extractClassGrade(cg.name);
      const gradeOverrideId = grade ? state.gradeTemplates?.[grade] : undefined;
      if (gradeOverrideId && byId.has(gradeOverrideId)) {
        return byId.get(gradeOverrideId)!;
      }
    }
  }
  const dayTplId = state.dayTemplates?.[String(day)];
  if (dayTplId && byId.has(dayTplId)) {
    return byId.get(dayTplId)!;
  }
  return templates[0] ?? null;
}
