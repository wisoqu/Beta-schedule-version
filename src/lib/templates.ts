import type { BellTemplate, LessonSlot, ScheduleState } from "../types.ts";
import { defaultShiftBellConfig, resolveTemplateForContext } from "./bells.ts";

/**
 * Возвращает список шаблонов звонков. Если в старом состоянии шаблонов ещё нет,
 * автоматически строит цветные шаблоны со сменными конфигами на основе state.slots.
 */
export function ensureTemplates(state: ScheduleState): BellTemplate[] {
  if (state.templates && state.templates.length > 0) {
    return state.templates.map((t, idx) => ({
      ...t,
      color: t.color || (["sky", "indigo", "amber", "emerald", "rose", "violet"][idx % 6] ?? "sky"),
    }));
  }

  const baseSlots = structuredClone(state.slots);
  const shortSlots: LessonSlot[] = state.shifts.flatMap((shift) => {
    const group = state.slots
      .filter((s) => s.shiftId === shift.id)
      .sort((a, b) => a.position - b.position);
    if (group.length === 0) return [];
    const first = group[0]!;
    const [h0, m0] = first.start.split(":").map(Number);
    let cursor = (h0 ?? 8) * 60 + (m0 ?? 30);
    return group.map((slot) => {
      const start = fmtMinutes(cursor);
      const end = fmtMinutes(cursor + 35);
      cursor += 35 + 10;
      return {
        ...slot,
        start,
        end,
      };
    });
  });

  const buildConfigs = (lessonDur: number, breakDur: number) =>
    Object.fromEntries(
      state.shifts.map((sh, i) => {
        const cfg = defaultShiftBellConfig(
          i,
          state.slots.filter((s) => s.shiftId === sh.id),
        );
        return [sh.id, { ...cfg, lessonDuration: lessonDur, breakDuration: breakDur }];
      }),
    );

  return [
    {
      id: "tpl_standard",
      name: "Обычный день (45 мин)",
      color: "sky",
      description: "Базовое расписание звонков для первой и второй смены (уроки по 45 минут).",
      shiftConfigs: buildConfigs(45, 10),
      slots: baseSlots,
    },
    {
      id: "tpl_monday",
      name: "Понедельник (Разговоры о важном)",
      color: "indigo",
      description: "Внеурочное занятие в начале дня и смещённая сетка звонков.",
      shiftConfigs: buildConfigs(45, 10),
      slots: baseSlots.map((sl) =>
        sl.shiftId === "first" && sl.position === 1
          ? { ...sl, label: "Кл. час / 1 урок", manual: true }
          : sl,
      ),
    },
    {
      id: "tpl_short",
      name: "Сокращённый день (35 мин)",
      color: "amber",
      description: "Предпраздничный или методический режим со звонками по 35 минут.",
      shiftConfigs: buildConfigs(35, 10),
      slots: shortSlots,
    },
  ];
}

function fmtMinutes(total: number): string {
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Активный шаблон для конкретного дня недели (0..6) и опционального класса
 * с учётом цепочки приоритетов: глобальные → шаблон дня → параллель → класс.
 */
export function activeTemplateForDay(
  state: ScheduleState,
  day: number,
  classGroupId?: string,
): BellTemplate | null {
  const templates = ensureTemplates(state);
  return resolveTemplateForContext(state, templates, day, classGroupId);
}

/**
 * Эффективные слоты звонков на конкретный день недели (и опциональный класс).
 * Синхронизирует ID со `state.slots`, а если в шаблоне больше уроков, чем в базовом `state.slots`,
 * включает и хвостовые слоты шаблона, сохраняя выравнивание по `position`.
 */
export function effectiveSlotsForDay(
  state: ScheduleState,
  day: number,
  classGroupId?: string,
): LessonSlot[] {
  const tpl = activeTemplateForDay(state, day, classGroupId);
  const hasExplicitAssignment = Boolean(
    state.dayTemplates?.[String(day)] ||
      (classGroupId && state.classTemplates?.[classGroupId]) ||
      classGroupId,
  );
  if (!tpl || (!hasExplicitAssignment && (!state.templates || state.templates.length === 0))) {
    return state.slots;
  }

  const baseByKey = new Map<string, LessonSlot>();
  for (const b of state.slots) {
    baseByKey.set(`${b.shiftId}|${b.position}`, b);
  }

  const overrideByKey = new Map<string, LessonSlot>();
  for (const s of tpl.slots) {
    overrideByKey.set(`${s.shiftId}|${s.position}`, s);
  }

  // Объединяем: для каждого слота в state.slots берём время из шаблона, если оно там есть;
  // но если в шаблоне уроков МЕНЬШЕ (например сокращённый день на 5 уроков), а у класса в state.slots есть урок на 6-м,
  // сохраняем слот из state.slots, чтобы ни один урок не пропал.
  const mergedKeys = new Set<string>([...baseByKey.keys(), ...overrideByKey.keys()]);
  const result: LessonSlot[] = [];
  for (const key of mergedKeys) {
    const base = baseByKey.get(key);
    const ov = overrideByKey.get(key);
    if (base && ov) {
      result.push({
        ...base,
        start: ov.start,
        end: ov.end,
        label: ov.label,
        manual: ov.manual,
        manualBreakAfter: ov.manualBreakAfter,
      });
    } else if (base) {
      result.push(base);
    } else if (ov) {
      result.push(ov);
    }
  }

  return result.sort((a, b) => a.shiftId.localeCompare(b.shiftId) || a.position - b.position);
}
