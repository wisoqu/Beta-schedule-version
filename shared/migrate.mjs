export const CURRENT_SCHEMA_VERSION = 3;

const NATURAL_COLLATOR = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });
const DEFAULT_COLORS = ["sky", "indigo", "amber", "emerald", "rose", "violet"];

/**
 * Безопасная миграция сохранённого состояния расписания (v0 / v1 / v2 → CURRENT_SCHEMA_VERSION = 3).
 * Сохраняет все уроки, накладки, разовые отмены/замены и справочники пользователя,
 * дополняя недостающие поля значениями по умолчанию и отсортировав кабинеты естественно.
 */
export function migrateScheduleState(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const s = structuredClone(raw);

  s.schemaVersion = CURRENT_SCHEMA_VERSION;
  s.meta = s.meta && typeof s.meta === "object" ? s.meta : { schoolName: "Гимназия № 42", academicYear: "2026/2027" };
  if (typeof s.meta.schoolName !== "string") s.meta.schoolName = "Гимназия № 42";
  if (typeof s.meta.academicYear !== "string") s.meta.academicYear = "2026/2027";

  s.shifts = Array.isArray(s.shifts) ? s.shifts : [];
  s.slots = Array.isArray(s.slots) ? s.slots : [];
  s.classGroups = Array.isArray(s.classGroups) ? s.classGroups : [];
  s.teachers = Array.isArray(s.teachers) ? s.teachers : [];
  s.classrooms = Array.isArray(s.classrooms) ? s.classrooms : [];
  s.subjects = Array.isArray(s.subjects) ? s.subjects : [];
  s.lessons = Array.isArray(s.lessons) ? s.lessons : [];
  s.acknowledged = Array.isArray(s.acknowledged) ? s.acknowledged : [];
  s.schoolDays = typeof s.schoolDays === "number" && [5, 6, 7].includes(s.schoolDays) ? s.schoolDays : 5;

  // Миграция activeDays (произвольный набор Пн..Вс)
  if (Array.isArray(s.activeDays) && s.activeDays.length > 0) {
    const clean = Array.from(
      new Set(s.activeDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
    ).sort((a, b) => a - b);
    s.activeDays = clean.length > 0 ? clean : Array.from({ length: s.schoolDays }, (_, i) => i);
  } else {
    s.activeDays = Array.from({ length: s.schoolDays }, (_, i) => i);
  }

  // Миграция цветов шаблонов
  if (Array.isArray(s.templates)) {
    s.templates = s.templates.map((tpl, idx) => ({
      ...tpl,
      color: typeof tpl.color === "string" && tpl.color ? tpl.color : DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
    }));
  }

  // Миграция глобальных bellConfigs по сменам, если ещё не заданы
  if (!s.bellConfigs || typeof s.bellConfigs !== "object" || Array.isArray(s.bellConfigs)) {
    const bellConfigs = {};
    for (let i = 0; i < s.shifts.length; i += 1) {
      const sh = s.shifts[i];
      const shSlots = s.slots.filter((sl) => sl.shiftId === sh.id).sort((a, b) => a.position - b.position);
      const firstStart = shSlots[0]?.start || (i === 0 ? "08:30" : "13:15");
      bellConfigs[sh.id] = {
        startTime: firstStart,
        lessonDuration: 45,
        breakDuration: 10,
        lessonsCount: Math.max(1, shSlots.length || (i === 0 ? 7 : 6)),
        longBreaks: i === 0 ? [{ afterPosition: 2, durationMinutes: 15 }, { afterPosition: 3, durationMinutes: 15 }] : [],
      };
    }
    s.bellConfigs = bellConfigs;
  }

  // Нормализация предметов (defaultTeacherId опционален)
  s.subjects = s.subjects.map((sub) => ({
    ...sub,
    shortName: typeof sub.shortName === "string" && sub.shortName.trim() ? sub.shortName : String(sub.name || "").slice(0, 6),
    defaultTeacherId: typeof sub.defaultTeacherId === "string" && sub.defaultTeacherId ? sub.defaultTeacherId : undefined,
  }));

  // Нормализация учителей (defaultClassroomId опционален)
  const roomIdSet = new Set(s.classrooms.map((c) => c.id));
  s.teachers = s.teachers.map((t) => ({
    ...t,
    subjects: Array.isArray(t.subjects) ? t.subjects : [],
    defaultClassroomId:
      typeof t.defaultClassroomId === "string" && roomIdSet.has(t.defaultClassroomId)
        ? t.defaultClassroomId
        : undefined,
  }));

  const teacherIdSet = new Set(s.teachers.map((t) => t.id));
  s.subjects = s.subjects.map((sub) => ({
    ...sub,
    defaultTeacherId: sub.defaultTeacherId && teacherIdSet.has(sub.defaultTeacherId) ? sub.defaultTeacherId : undefined,
  }));

  // Автовычисление этажа и естественная сортировка кабинетов
  s.classrooms = s.classrooms
    .map((room) => {
      const floor = room.floor !== undefined && room.floor !== "" ? String(room.floor) : inferRoomFloor(room.name);
      return {
        ...room,
        ...(floor ? { floor } : {}),
      };
    })
    .sort((a, b) => NATURAL_COLLATOR.compare(String(a.name || ""), String(b.name || "")));

  // Чистим несуществующие ключи classDaySlotCounts
  if (s.classDaySlotCounts && typeof s.classDaySlotCounts === "object" && !Array.isArray(s.classDaySlotCounts)) {
    const classIds = new Set(s.classGroups.map((c) => c.id));
    const cleaned = {};
    for (const [k, v] of Object.entries(s.classDaySlotCounts)) {
      const [cid, dayStr] = k.split("|");
      const dayNum = Number(dayStr);
      if (cid && classIds.has(cid) && Number.isInteger(dayNum) && dayNum >= 0 && dayNum <= 6 && Number.isInteger(v) && v >= 0 && v <= 30) {
        cleaned[k] = v;
      }
    }
    s.classDaySlotCounts = cleaned;
  }

  return s;
}

export function inferRoomFloor(name) {
  const m = String(name || "").trim().match(/(\d+)/);
  if (!m) return undefined;
  const digits = m[1];
  if (digits.length >= 3) return digits[0];
  return undefined;
}
