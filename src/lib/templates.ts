import type { BellTemplate, LessonSlot, ScheduleState } from "../types.ts";

/**
 * Возвращает список шаблонов звонков. Если в старом состоянии шаблонов ещё нет,
 * автоматически строит базовый и сокращённый шаблоны на основе state.slots.
 */
export function ensureTemplates(state: ScheduleState): BellTemplate[] {
  if (state.templates && state.templates.length > 0) {
    return state.templates;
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

  return [
    {
      id: "tpl_standard",
      name: "Обычный день (45 мин)",
      description: "Базовое расписание звонков для первой и второй смены (уроки по 45 минут).",
      slots: baseSlots,
    },
    {
      id: "tpl_monday",
      name: "Понедельник (Разговоры о важном)",
      description: "Внеурочное занятие в начале дня и смещённая сетка звонков.",
      slots: baseSlots.map((sl) =>
        sl.shiftId === "first" && sl.position === 1
          ? { ...sl, label: "Кл. час / 1 урок" }
          : sl,
      ),
    },
    {
      id: "tpl_short",
      name: "Сокращённый день (35 мин)",
      description: "Предпраздничный или методический режим со звонками по 35 минут.",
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
 * Активный шаблон для конкретного дня недели (0..5).
 */
export function activeTemplateForDay(state: ScheduleState, day: number): BellTemplate | null {
  const templates = ensureTemplates(state);
  const assignedId = state.dayTemplates?.[String(day)];
  if (assignedId) {
    const found = templates.find((t) => t.id === assignedId);
    if (found) return found;
  }
  return templates[0] ?? null;
}

/**
 * Эффективные слоты звонков на конкретный день недели с учётом назначенного шаблона.
 * ID слотов совпадают с базовыми слотами, меняется время начала/конца и подпись.
 */
export function effectiveSlotsForDay(state: ScheduleState, day: number): LessonSlot[] {
  const tpl = activeTemplateForDay(state, day);
  if (!tpl || !state.dayTemplates?.[String(day)]) {
    return state.slots;
  }
  const overrideByKey = new Map<string, LessonSlot>();
  for (const s of tpl.slots) {
    overrideByKey.set(`${s.shiftId}|${s.position}`, s);
  }
  return state.slots.map((base) => {
    const ov = overrideByKey.get(`${base.shiftId}|${base.position}`);
    if (!ov) return base;
    return {
      ...base,
      start: ov.start,
      end: ov.end,
      label: ov.label,
    };
  });
}
