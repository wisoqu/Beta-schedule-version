export const CURRENT_SCHEMA_VERSION = 2;

const NATURAL_COLLATOR = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/**
 * Безопасная миграция сохранённого состояния расписания (v0 / v1 → CURRENT_SCHEMA_VERSION).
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

  // Автовычисление этажа (если не заполнен) по первой цифре многозначного номера и естественная сортировка кабинетов
  s.classrooms = s.classrooms
    .map((room) => {
      const floor = room.floor !== undefined && room.floor !== "" ? String(room.floor) : inferRoomFloor(room.name);
      return {
        ...room,
        ...(floor ? { floor } : {}),
      };
    })
    .sort((a, b) => NATURAL_COLLATOR.compare(String(a.name || ""), String(b.name || "")));

  return s;
}

export function inferRoomFloor(name) {
  const m = String(name || "").trim().match(/(\d+)/);
  if (!m) return undefined;
  const digits = m[1];
  if (digits.length >= 3) return digits[0];
  return undefined;
}
