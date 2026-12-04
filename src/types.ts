/**
 * Модель данных бета-доски расписания.
 *
 * Расписание хранится целиком в браузере (localStorage) — это осознанное
 * ограничение бета-версии: прототип должен был быть готов к показу «завучу»
 * без развёртывания сервера и базы данных.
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
}

/** Учебный класс (5А, 7Б …). */
export interface ClassGroup {
  id: string;
  name: string;
  /** Смена, в которой класс учится. */
  shiftId: string;
  order: number;
}

export interface Teacher {
  id: string;
  fullName: string;
  /** Предмет, который ведёт педагог (для подсказок и фильтров). */
  subjects: string[];
  position?: string;
}

export interface Classroom {
  id: string;
  name: string;
  /** Вместимость — используется как подсказка при выборе кабинета. */
  capacity?: number;
  floor?: string;
  role?: string;
}

export interface Subject {
  id: string;
  name: string;
  /** Короткая подпись для карточки урока. */
  shortName: string;
}

/**
 * Один урок в одной ячейке доски: класс + день + слот.
 * Совмещёнка реализована как пара уроков, связанных полем mergedWithId:
 * обе записи лежат в соседних колонках одного класса-участника.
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
  meta: {
    schoolName: string;
    academicYear: string;
  };
  shifts: Shift[];
  slots: LessonSlot[];
  classGroups: ClassGroup[];
  teachers: Teacher[];
  classrooms: Classroom[];
  subjects: Subject[];
  lessons: Lesson[];
  /** Ключи конфликтов, отмеченных завучем как «это не ошибка». */
  acknowledged: string[];
  /** Дни недели, включённые в расписание (обычно 5 — Пн–Пт). */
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
  /** Короткий заголовок: «Педагог занят в двух уроках». */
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
