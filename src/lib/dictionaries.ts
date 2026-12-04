import { makeId } from "./ids.ts";
import { parseTime, rangesOverlap } from "./time.ts";
import { effectiveSlotsForDay } from "./templates.ts";
import type { Classroom, ClassGroup, ScheduleState, Subject, Teacher } from "../types.ts";

const NATURAL_COLLATOR = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/** Школьный алфавит литер классов (без Ё, Й, Ъ, Ы, Ь). */
export const CLASS_LETTERS = [
  "А",
  "Б",
  "В",
  "Г",
  "Д",
  "Е",
  "Ж",
  "З",
  "И",
  "К",
  "Л",
  "М",
] as const;

export interface ClassPreset {
  id: string;
  label: string;
  gradeFrom: number;
  gradeTo: number;
  letterFrom: string;
  letterTo: string;
}

export const CLASS_PRESETS: ClassPreset[] = [
  { id: "5-11_a-g", label: "5–11, А–Г", gradeFrom: 5, gradeTo: 11, letterFrom: "А", letterTo: "Г" },
  { id: "5-11_a-b", label: "5–11, А–Б", gradeFrom: 5, gradeTo: 11, letterFrom: "А", letterTo: "Б" },
  { id: "5-9_a-d", label: "5–9, А–Д", gradeFrom: 5, gradeTo: 9, letterFrom: "А", letterTo: "Д" },
  { id: "10-11_a-v", label: "10–11, А–В", gradeFrom: 10, gradeTo: 11, letterFrom: "А", letterTo: "В" },
];

/** Стандартный набор школьных предметов для 5–11 классов. */
export const STANDARD_SUBJECT_PRESET: Array<{ name: string; shortName: string }> = [
  { name: "Математика", shortName: "Матем." },
  { name: "Алгебра", shortName: "Алг." },
  { name: "Геометрия", shortName: "Геом." },
  { name: "Вероятность и статистика", shortName: "ВиС" },
  { name: "Русский язык", shortName: "Рус. яз." },
  { name: "Литература", shortName: "Литер." },
  { name: "Английский язык", shortName: "Англ." },
  { name: "Немецкий язык", shortName: "Нем." },
  { name: "Французский язык", shortName: "Франц." },
  { name: "История", shortName: "Ист." },
  { name: "Обществознание", shortName: "Общ." },
  { name: "География", shortName: "Геогр." },
  { name: "Биология", shortName: "Биол." },
  { name: "Физика", shortName: "Физ." },
  { name: "Химия", shortName: "Хим." },
  { name: "Информатика", shortName: "Инф." },
  { name: "Физическая культура", shortName: "Физ-ра" },
  { name: "Труд (технология)", shortName: "Труд" },
  { name: "ИЗО", shortName: "ИЗО" },
  { name: "Музыка", shortName: "Муз." },
  { name: "ОБЗР", shortName: "ОБЗР" },
  { name: "Индивидуальный проект", shortName: "Проект" },
  { name: "Разговоры о важном", shortName: "РоВ" },
];

/**
 * Естественное сравнение названий (2 < 10 < 101 < 209 < 209А < 209Б < 210).
 */
export function compareNatural(a: string, b: string): number {
  return NATURAL_COLLATOR.compare(a.trim(), b.trim());
}

/**
 * Возвращает новый массив кабинетов в строгой естественной сортировке.
 */
export function sortClassroomsNaturally<T extends { name: string }>(rooms: readonly T[]): T[] {
  return [...rooms].sort((a, b) => compareNatural(a.name, b.name));
}

/**
 * Вычисляет этаж кабинета: если задан явно — берёт его, иначе определяет
 * по первой цифре многозначного номера (101 → "1", 209А → "2", каб. 305 → "3").
 */
export function getClassroomFloor(room: Pick<Classroom, "name" | "floor">): string {
  if (room.floor && room.floor.trim()) return room.floor.trim();
  const match = room.name.trim().match(/(\d+)/);
  if (!match) return "";
  const digits = match[1]!;
  if (digits.length >= 3) return digits[0]!;
  return "";
}

/**
 * Генерирует список названий классов по диапазону параллелей (например 5..11)
 * и диапазону литер (например А..Д).
 */
export function generateClassNames(
  gradeFrom: number,
  gradeTo: number,
  letterFrom: string,
  letterTo: string,
): string[] {
  const gMin = Math.max(1, Math.min(gradeFrom, gradeTo));
  const gMax = Math.min(12, Math.max(gradeFrom, gradeTo));
  const idxA = CLASS_LETTERS.indexOf(letterFrom.toUpperCase() as (typeof CLASS_LETTERS)[number]);
  const idxB = CLASS_LETTERS.indexOf(letterTo.toUpperCase() as (typeof CLASS_LETTERS)[number]);
  if (idxA < 0 || idxB < 0) return [];
  const lMin = Math.min(idxA, idxB);
  const lMax = Math.max(idxA, idxB);

  const result: string[] = [];
  for (let g = gMin; g <= gMax; g += 1) {
    for (let l = lMin; l <= lMax; l += 1) {
      result.push(`${g}${CLASS_LETTERS[l]}`);
    }
  }
  return result;
}

export interface RoomGeneratorOptions {
  from: number;
  to: number;
  prefix?: string;
  /** Список суффиксов через запятую или массив (например "" и "А" или ["", "А"]). */
  suffixes?: string[];
  floor?: string;
  role?: string;
}

/**
 * Генерирует список названий кабинетов в диапазоне `from..to` с поддержкой префикса и суффиксов.
 * Например: from=201, to=203, prefix="", suffixes=["", "А"] → ["201", "201А", "202", "202А", "203", "203А"],
 * либо при одном суффиксе ["А"] для 209..209 → ["209А"].
 */
export function generateClassroomNames(opts: RoomGeneratorOptions): string[] {
  if (!Number.isFinite(opts.from) || !Number.isFinite(opts.to)) return [];
  const start = Math.max(0, Math.trunc(Math.min(opts.from, opts.to)));
  const end = Math.min(9999, Math.trunc(Math.max(opts.from, opts.to)));
  if (end - start > 500) return [];

  const prefix = (opts.prefix ?? "").trim();
  const rawSuffixes = opts.suffixes && opts.suffixes.length > 0 ? opts.suffixes : [""];
  const suffixes = rawSuffixes.map((s) => s.trim());

  const names: string[] = [];
  for (let n = start; n <= end; n += 1) {
    for (const suf of suffixes) {
      names.push(`${prefix}${n}${suf}`);
    }
  }
  return Array.from(new Set(names)).sort(compareNatural);
}

export interface RoomAvailabilityItem {
  classroom: Classroom;
  floorLabel: string;
  busy: boolean;
  /** Описание, кем занят кабинет в данный слот (например «5А · Математика · Иванова М.П.»). */
  occupiedBy: string[];
  /** Закреплён ли кабинет за выбранным педагогом как основной. */
  isTeacherDefault: boolean;
}

/**
 * Строит список кабинетов для подсказки выбора в редакторе урока:
 * - учитывает поисковый запрос и фильтр этажа,
 * - определяет занятость с учётом пересечения интервалов времени между сменами,
 * - ставит свободные кабинеты сверху (с приоритетом закреплённого за учителем), занятые — ниже,
 * - внутри каждой группы сохраняет естественную сортировку (2, 10, 101, 209, 209А).
 */
export function buildClassroomSuggestions(params: {
  state: ScheduleState;
  day: number;
  slotId: string;
  excludeLessonIds?: string[];
  teacherId?: string;
  query?: string;
  onlyFree?: boolean;
}): RoomAvailabilityItem[] {
  const {
    state,
    day,
    slotId,
    excludeLessonIds = [],
    teacherId = "",
    query = "",
    onlyFree = false,
  } = params;

  const daySlots = effectiveSlotsForDay(state, day);
  const slotById = new Map(daySlots.map((s) => [s.id, s]));
  const currentSlot = slotById.get(slotId) ?? state.slots.find((s) => s.id === slotId);
  const currentRange = currentSlot
    ? { start: parseTime(currentSlot.start), end: parseTime(currentSlot.end) }
    : null;

  const excluded = new Set(excludeLessonIds.filter(Boolean));
  const classById = new Map(state.classGroups.map((c) => [c.id, c.name]));
  const subjectById = new Map(state.subjects.map((s) => [s.id, s.shortName || s.name]));
  const teacherById = new Map(state.teachers.map((t) => [t.id, t]));
  const selectedTeacher = teacherId ? teacherById.get(teacherId) : undefined;

  // Находим все уроки этого дня, пересекающиеся по времени с текущим слотом
  const occupantsByRoom = new Map<string, string[]>();
  if (currentRange) {
    for (const lesson of state.lessons) {
      if (lesson.day !== day || !lesson.classroomId || excluded.has(lesson.id)) continue;
      const otherSlot = slotById.get(lesson.slotId) ?? state.slots.find((s) => s.id === lesson.slotId);
      if (!otherSlot) continue;
      const otherRange = { start: parseTime(otherSlot.start), end: parseTime(otherSlot.end) };
      if (!rangesOverlap(currentRange, otherRange)) continue;

      const className = classById.get(lesson.classGroupId) ?? "Класс";
      const subName = subjectById.get(lesson.subjectId) ?? "";
      const tName = teacherById.get(lesson.teacherId)?.fullName ?? "";
      const label = [className, subName, tName].filter(Boolean).join(" · ");
      const list = occupantsByRoom.get(lesson.classroomId) ?? [];
      list.push(label);
      occupantsByRoom.set(lesson.classroomId, list);
    }
  }

  const q = query.trim().toLowerCase();
  const sortedRooms = sortClassroomsNaturally(state.classrooms);

  const items: RoomAvailabilityItem[] = [];
  for (const room of sortedRooms) {
    const floor = getClassroomFloor(room);
    const floorLabel = floor ? `${floor} этаж` : "Прочие кабинеты";
    if (q) {
      const hay = `${room.name} ${floorLabel} ${room.role ?? ""} ${room.description ?? ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const occupiedBy = occupantsByRoom.get(room.id) ?? [];
    const busy = occupiedBy.length > 0;
    if (onlyFree && busy) continue;

    items.push({
      classroom: room,
      floorLabel,
      busy,
      occupiedBy,
      isTeacherDefault: Boolean(selectedTeacher?.defaultClassroomId === room.id),
    });
  }

  // Свободные сверху (среди свободных первым идёт основной кабинет выбранного учителя), затем занятые;
  // внутри каждой подгруппы — естественная сортировка номеров.
  items.sort((a, b) => {
    if (a.busy !== b.busy) return a.busy ? 1 : -1;
    if (!a.busy && a.isTeacherDefault !== b.isTeacherDefault) {
      return a.isTeacherDefault ? -1 : 1;
    }
    return compareNatural(a.classroom.name, b.classroom.name);
  });

  return items;
}

/** Формат файла экспорта/импорта справочников. */
export interface DictionariesBundle {
  kind: "schedule-dictionaries";
  version: 1;
  exportedAt: string;
  classGroups: ClassGroup[];
  subjects: Subject[];
  classrooms: Classroom[];
  teachers: Teacher[];
}

export function serializeDictionaries(state: ScheduleState): string {
  const bundle: DictionariesBundle = {
    kind: "schedule-dictionaries",
    version: 1,
    exportedAt: new Date().toISOString(),
    classGroups: structuredClone(state.classGroups),
    subjects: structuredClone(state.subjects),
    classrooms: sortClassroomsNaturally(structuredClone(state.classrooms)),
    teachers: structuredClone(state.teachers),
  };
  return JSON.stringify(bundle, null, 2);
}

/**
 * Валидирует и объединяет/заменяет справочники из JSON-файла с текущим состоянием.
 * При mode === "merge" существующие записи со совпадающим именем обновляются без потери ID
 * (чтобы уже расставленные уроки на доске не потеряли связи!), а новые добавляются.
 */
export function parseAndApplyDictionaries(
  state: ScheduleState,
  rawJson: string,
  mode: "merge" | "replace" = "merge",
): { ok: true; next: ScheduleState; summary: string } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: "Файл не является корректным JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Некорректная структура JSON справочников." };
  }
  const obj = parsed as Partial<DictionariesBundle>;
  const inClasses = Array.isArray(obj.classGroups) ? obj.classGroups : [];
  const inSubjects = Array.isArray(obj.subjects) ? obj.subjects : [];
  const inRooms = Array.isArray(obj.classrooms) ? obj.classrooms : [];
  const inTeachers = Array.isArray(obj.teachers) ? obj.teachers : [];

  if (
    inClasses.length === 0 &&
    inSubjects.length === 0 &&
    inRooms.length === 0 &&
    inTeachers.length === 0
  ) {
    return {
      ok: false,
      error: "В JSON не найдено ни одного списка справочников (classGroups, subjects, classrooms, teachers).",
    };
  }

  const defaultShiftId = state.shifts[0]?.id ?? "first";
  const shiftIds = new Set(state.shifts.map((s) => s.id));
  const next = structuredClone(state);

  if (mode === "replace") {
    next.classrooms = [];
    next.subjects = [];
    next.teachers = [];
    next.classGroups = [];
  }

  // 1. Кабинеты (сопоставляем по id или имени, запоминаем маппинг старых id -> реальных id)
  const roomIdMap = new Map<string, string>();
  let addedRooms = 0;
  for (const r of inRooms) {
    if (!r || typeof r.name !== "string" || !r.name.trim()) continue;
    const name = r.name.trim();
    const existing =
      next.classrooms.find((c) => c.id === r.id) ??
      next.classrooms.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (r.floor !== undefined) existing.floor = String(r.floor);
      if (r.role !== undefined) existing.role = String(r.role);
      if (typeof r.capacity === "number") existing.capacity = r.capacity;
      if (r.description !== undefined) existing.description = String(r.description);
      if (r.id) roomIdMap.set(r.id, existing.id);
    } else {
      const id = r.id && typeof r.id === "string" ? r.id : makeId("room");
      const floor = r.floor ? String(r.floor) : getClassroomFloor({ name, floor: undefined }) || undefined;
      next.classrooms.push({
        id,
        name,
        floor,
        role: typeof r.role === "string" ? r.role : undefined,
        capacity: typeof r.capacity === "number" ? r.capacity : undefined,
        description: typeof r.description === "string" ? r.description : undefined,
      });
      if (r.id) roomIdMap.set(r.id, id);
      addedRooms += 1;
    }
  }
  next.classrooms = sortClassroomsNaturally(next.classrooms);

  // 2. Предметы (сначала без defaultTeacherId, привяжем после импорта учителей)
  const subjectIdMap = new Map<string, string>();
  const pendingSubjectTeacher: Array<{ subId: string; rawTeacherId: string }> = [];
  let addedSubjects = 0;
  for (const s of inSubjects) {
    if (!s || typeof s.name !== "string" || !s.name.trim()) continue;
    const name = s.name.trim();
    const shortName =
      typeof s.shortName === "string" && s.shortName.trim() ? s.shortName.trim() : name.slice(0, 6);
    const existing =
      next.subjects.find((x) => x.id === s.id) ??
      next.subjects.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const targetId = existing ? existing.id : s.id && typeof s.id === "string" ? s.id : makeId("subject");
    if (existing) {
      existing.name = name;
      existing.shortName = shortName;
    } else {
      next.subjects.push({ id: targetId, name, shortName });
      addedSubjects += 1;
    }
    if (s.id) subjectIdMap.set(s.id, targetId);
    if (typeof s.defaultTeacherId === "string" && s.defaultTeacherId) {
      pendingSubjectTeacher.push({ subId: targetId, rawTeacherId: s.defaultTeacherId });
    }
  }

  // 3. Учителя
  const teacherIdMap = new Map<string, string>();
  const validSubIds = new Set(next.subjects.map((x) => x.id));
  const validRoomIds = new Set(next.classrooms.map((x) => x.id));
  let addedTeachers = 0;
  for (const t of inTeachers) {
    if (!t || typeof t.fullName !== "string" || !t.fullName.trim()) continue;
    const fullName = t.fullName.trim();
    const mappedSubjects = Array.isArray(t.subjects)
      ? t.subjects
          .map((sid) => subjectIdMap.get(sid) ?? sid)
          .filter((sid): sid is string => typeof sid === "string" && validSubIds.has(sid))
      : [];
    const mappedRoom =
      typeof t.defaultClassroomId === "string"
        ? (roomIdMap.get(t.defaultClassroomId) ?? t.defaultClassroomId)
        : undefined;
    const defaultClassroomId = mappedRoom && validRoomIds.has(mappedRoom) ? mappedRoom : undefined;

    const existing =
      next.teachers.find((x) => x.id === t.id) ??
      next.teachers.find((x) => x.fullName.toLowerCase() === fullName.toLowerCase());
    if (existing) {
      if (mappedSubjects.length > 0) {
        existing.subjects = Array.from(new Set([...existing.subjects, ...mappedSubjects]));
      }
      if (typeof t.position === "string") existing.position = t.position;
      if (typeof t.description === "string") existing.description = t.description;
      if (defaultClassroomId) existing.defaultClassroomId = defaultClassroomId;
      if (t.id) teacherIdMap.set(t.id, existing.id);
    } else {
      const id = t.id && typeof t.id === "string" ? t.id : makeId("teacher");
      next.teachers.push({
        id,
        fullName,
        subjects: mappedSubjects,
        position: typeof t.position === "string" ? t.position : undefined,
        description: typeof t.description === "string" ? t.description : undefined,
        defaultClassroomId,
      });
      if (t.id) teacherIdMap.set(t.id, id);
      addedTeachers += 1;
    }
  }

  // Проставляем defaultTeacherId у предметов
  const validTeacherIds = new Set(next.teachers.map((x) => x.id));
  for (const item of pendingSubjectTeacher) {
    const mappedTid = teacherIdMap.get(item.rawTeacherId) ?? item.rawTeacherId;
    if (validTeacherIds.has(mappedTid)) {
      const sub = next.subjects.find((x) => x.id === item.subId);
      if (sub) sub.defaultTeacherId = mappedTid;
    }
  }

  // 4. Классы
  let addedClasses = 0;
  let orderCursor = next.classGroups.reduce((m, c) => Math.max(m, c.order), -1) + 1;
  for (const c of inClasses) {
    if (!c || typeof c.name !== "string" || !c.name.trim()) continue;
    const name = c.name.trim();
    const shiftId = typeof c.shiftId === "string" && shiftIds.has(c.shiftId) ? c.shiftId : defaultShiftId;
    const existing =
      next.classGroups.find((x) => x.id === c.id) ??
      next.classGroups.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (typeof c.description === "string") existing.description = c.description;
      if (!next.lessons.some((l) => l.classGroupId === existing.id)) {
        existing.shiftId = shiftId;
      }
    } else {
      const id = c.id && typeof c.id === "string" ? c.id : makeId("class");
      next.classGroups.push({
        id,
        name,
        shiftId,
        order: orderCursor++,
        description: typeof c.description === "string" ? c.description : undefined,
      });
      addedClasses += 1;
    }
  }

  // При полной замене очистим осиротевшие ссылки у уроков
  if (mode === "replace") {
    const cSet = new Set(next.classGroups.map((x) => x.id));
    const sSet = new Set(next.subjects.map((x) => x.id));
    const tSet = new Set(next.teachers.map((x) => x.id));
    const rSet = new Set(next.classrooms.map((x) => x.id));
    next.lessons = next.lessons
      .filter((l) => cSet.has(l.classGroupId))
      .map((l) => ({
        ...l,
        subjectId: sSet.has(l.subjectId) ? l.subjectId : "",
        teacherId: tSet.has(l.teacherId) ? l.teacherId : "",
        classroomId: rSet.has(l.classroomId) ? l.classroomId : "",
      }));
  }

  return {
    ok: true,
    next,
    summary: `Импортировано новых: классов ${addedClasses}, предметов ${addedSubjects}, кабинетов ${addedRooms}, учителей ${addedTeachers}`,
  };
}
