/**
 * Модель данных электронной доски расписания.
 *
 * В серверном режиме данные хранятся в SQLite (/api/state) с контролем версий;
 * в автономном (браузерном) режиме — в localStorage.
 */

/** Индекс дня недели: 0 — понедельник … 5 — суббота. */
export type DayIndex = 0 | 1 | 2 | 3 | 4 | 5;

export const WEEKDAYS = 5; // Пн–Пт по умолчанию

export interface Shift {
  id: string;
  name: string;
  order: number;
}

/** Урок по времени внутри смены (строка сетки). */
export interface LessonSlot {
  id: string;
  shiftId: string;
  /** Порядковый номер урока в смене, начиная с 1. */
  position: number;
  /** Начало в формате HH:MM. */
  start: string;
  /** Конец в формате HH:MM. */
  end: string;
  /** Необязательная подпись режима дня (например, «Классный час»). */
  label?: string;
}

/** Шаблон звонков и сетки времени (базовый день, сокращённый день, понедельник и т.д.). */
export interface BellTemplate {
  id: string;
  name: string;
  description?: string;
  slots: LessonSlot[];
}

/** Учебный класс (5А, 7Б … — среднее и старшее звено, без начальной школы). */
export interface ClassGroup {
  id: string;
  name: string;
  /** Смена, в которой класс учится. */
  shiftId: string;
  order: number;
  description?: string;
}

export interface Teacher {
  id: string;
  fullName: string;
  /** Предметы, которые ведёт педагог (для подсказок и фильтров). */
  subjects: string[];
  position?: string;
  description?: string;
  /** Основной закреплённый за учителем кабинет. */
  defaultClassroomId?: string;
}

export interface Classroom {
  id: string;
  name: string;
  /** Вместимость — используется как подсказка при выборе кабинета. */
  capacity?: number;
  floor?: string;
  role?: string;
  description?: string;
}

export interface Subject {
  id: string;
  name: string;
  /** Короткая подпись для компактной карточки урока. */
  shortName: string;
  /** Учитель по умолчанию для этого предмета. */
  defaultTeacherId?: string;
}

/**
 * Один урок в одной ячейке доски: класс + день + слот.
 * Совмещёнка реализована как пара уроков, связанных полем mergedWithId.
 */
export interface Lesson {
  id: string;
  classGroupId: string;
  day: number;
  slotId: string;
  subjectId: string;
  teacherId: string;
  classroomId: string;
  note: string;
  /** id второго урока совмещёнки (взаимная связь). */
  mergedWithId: string | null;
  cancelledDates?: string[];
  /** Разовые замены, не меняющие постоянное недельное расписание. */
  overrides?: Record<string, { subjectId?: string; teacherId?: string; classroomId?: string; note?: string }>;
}

export interface ScheduleState {
  schemaVersion?: number;
  meta: {
    schoolName: string;
    academicYear: string;
    timezone?: string;
    description?: string;
  };
  shifts: Shift[];
  slots: LessonSlot[];
  /** Шаблоны звонков (стандартный день, сокращённый день и т.д.). */
  templates?: BellTemplate[];
  /** Привязка дня недели ("0".."5") к шаблону звонков (если отличается от базового). */
  dayTemplates?: Record<string, string>;
  classGroups: ClassGroup[];
  teachers: Teacher[];
  classrooms: Classroom[];
  subjects: Subject[];
  lessons: Lesson[];
  /** Ключи конфликтов, отмеченных завучем как «это не ошибка». */
  acknowledged: string[];
  /** Дни недели, включённые в расписание (5 — Пн–Пт или 6 — Пн–Сб). */
  schoolDays: number;
}

export type DictionaryKind = "teacher" | "classroom" | "subject" | "classGroup";

export type ConflictType = "teacher" | "classroom" | "class";

export interface Conflict {
  /** Стабильный ключ: тип + отсортированные id уроков. */
  key: string;
  type: ConflictType;
  day: number;
  slotId: string;
  start: string;
  end: string;
  lessonIds: string[];
  /** Короткий заголовок: «Педагог в двух уроках одновременно». */
  title: string;
  /** Подробности с именами. */
  detail: string;
  /** Названия затронутых классов. */
  classNames: string[];
}

export interface ScheduleStateHistory {
  past: ScheduleState[];
  present: ScheduleState;
  future: ScheduleState[];
}
