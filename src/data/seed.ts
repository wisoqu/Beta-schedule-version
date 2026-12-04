import { makeId } from "../lib/ids.ts";
import type {
  Classroom,
  ClassGroup,
  Lesson,
  LessonSlot,
  ScheduleState,
  Shift,
  Subject,
  Teacher,
} from "../types.ts";

const DEFAULT_SHIFTS: Shift[] = [
  { id: "first", name: "Первая смена", order: 0 },
  { id: "second", name: "Вторая смена", order: 1 },
];

const DEFAULT_SLOTS: LessonSlot[] = [
  { id: "s1_1", shiftId: "first", position: 1, start: "08:30", end: "09:15" },
  { id: "s1_2", shiftId: "first", position: 2, start: "09:25", end: "10:10" },
  { id: "s1_3", shiftId: "first", position: 3, start: "10:25", end: "11:10" },
  { id: "s1_4", shiftId: "first", position: 4, start: "11:25", end: "12:10" },
  { id: "s1_5", shiftId: "first", position: 5, start: "12:20", end: "13:05" },
  { id: "s1_6", shiftId: "first", position: 6, start: "13:15", end: "14:00" },
  { id: "s1_7", shiftId: "first", position: 7, start: "14:10", end: "14:55" },
  { id: "s2_1", shiftId: "second", position: 1, start: "13:15", end: "14:00" },
  { id: "s2_2", shiftId: "second", position: 2, start: "14:10", end: "14:55" },
  { id: "s2_3", shiftId: "second", position: 3, start: "15:05", end: "15:50" },
  { id: "s2_4", shiftId: "second", position: 4, start: "16:00", end: "16:45" },
  { id: "s2_5", shiftId: "second", position: 5, start: "16:55", end: "17:40" },
  { id: "s2_6", shiftId: "second", position: 6, start: "17:50", end: "18:35" },
];

const DEFAULT_SUBJECTS: Subject[] = [
  { id: "sub_math", name: "Математика", shortName: "Матем." },
  { id: "sub_alg", name: "Алгебра", shortName: "Алг." },
  { id: "sub_geom", name: "Геометрия", shortName: "Геом." },
  { id: "sub_rus", name: "Русский язык", shortName: "Рус. яз." },
  { id: "sub_lit", name: "Литература", shortName: "Литер." },
  { id: "sub_eng", name: "Английский язык", shortName: "Англ." },
  { id: "sub_hist", name: "История", shortName: "Ист." },
  { id: "sub_soc", name: "Обществознание", shortName: "Общ." },
  { id: "sub_geo", name: "География", shortName: "Геогр." },
  { id: "sub_bio", name: "Биология", shortName: "Биол." },
  { id: "sub_phys", name: "Физика", shortName: "Физ." },
  { id: "sub_chem", name: "Химия", shortName: "Хим." },
  { id: "sub_inf", name: "Информатика", shortName: "Инф." },
  { id: "sub_pe", name: "Физическая культура", shortName: "Физ-ра" },
  { id: "sub_tech", name: "Труд (технология)", shortName: "Труд" },
  { id: "sub_art", name: "ИЗО", shortName: "ИЗО" },
  { id: "sub_mus", name: "Музыка", shortName: "Муз." },
  { id: "sub_obzr", name: "ОБЗР", shortName: "ОБЗР" },
];

function buildDefaultClassrooms(): Classroom[] {
  const rooms: Classroom[] = [];
  // 1 этаж: 101–120 (20 кабинетов)
  for (let n = 101; n <= 120; n += 1) {
    rooms.push({
      id: `r_${n}`,
      name: String(n),
      floor: "1",
      role: n === 119 || n === 120 ? "Спортзал" : undefined,
    });
  }
  // 2 этаж: 201–209 + 209А (10 кабинетов)
  for (let n = 201; n <= 209; n += 1) {
    rooms.push({ id: `r_${n}`, name: String(n), floor: "2" });
  }
  rooms.push({ id: "r_209a", name: "209А", floor: "2" });
  // 3 этаж: 301–309 (9 кабинетов)
  for (let n = 301; n <= 309; n += 1) {
    rooms.push({ id: `r_${n}`, name: String(n), floor: "3" });
  }
  // 4 этаж: 401–409 (9 кабинетов)
  for (let n = 401; n <= 409; n += 1) {
    rooms.push({ id: `r_${n}`, name: String(n), floor: "4" });
  }
  // Итого: 20 + 10 + 9 + 9 = 48 кабинетов
  return rooms;
}

/**
 * Начальное пустое состояние для первого запуска сервера:
 * смены, звонки, предметы и кабинеты готовы, уроков/классов/педагогов нет.
 */
export function createInitialState(): ScheduleState {
  return {
    meta: {
      schoolName: "Гимназия № 42",
      academicYear: "2026/2027",
      timezone: "Europe/Moscow",
    },
    shifts: structuredClone(DEFAULT_SHIFTS),
    slots: structuredClone(DEFAULT_SLOTS),
    classGroups: [],
    teachers: [],
    classrooms: buildDefaultClassrooms(),
    subjects: structuredClone(DEFAULT_SUBJECTS),
    lessons: [],
    acknowledged: [],
    schoolDays: 5,
  };
}

/**
 * Демонстрационное расписание для показа завучу и для автоматических тестов:
 * 2 смены, классы, педагоги, более 100 уроков, пример совмещёнки и накладок.
 */
export function createDemoState(): ScheduleState {
  const base = createInitialState();

  const classGroups: ClassGroup[] = [
    { id: "c_5a", name: "5А", shiftId: "first", order: 0 },
    { id: "c_5b", name: "5Б", shiftId: "first", order: 1 },
    { id: "c_6a", name: "6А", shiftId: "first", order: 2 },
    { id: "c_6b", name: "6Б", shiftId: "first", order: 3 },
    { id: "c_9a", name: "9А", shiftId: "first", order: 4 },
    { id: "c_7a", name: "7А", shiftId: "second", order: 5 },
    { id: "c_7b", name: "7Б", shiftId: "second", order: 6 },
    { id: "c_8a", name: "8А", shiftId: "second", order: 7 },
  ];

  const teachers: Teacher[] = [
    { id: "t_ivanova", fullName: "Иванова М.П.", position: "Учитель математики", subjects: ["sub_math", "sub_alg", "sub_geom"] },
    { id: "t_petrova", fullName: "Петрова Е.В.", position: "Учитель русского языка", subjects: ["sub_rus", "sub_lit"] },
    { id: "t_smirnov", fullName: "Смирнов А.И.", position: "Учитель истории", subjects: ["sub_hist", "sub_soc"] },
    { id: "t_kuznetsova", fullName: "Кузнецова О.С.", position: "Учитель английского языка", subjects: ["sub_eng"] },
    { id: "t_volkov", fullName: "Волков Д.Н.", position: "Учитель физики и информатики", subjects: ["sub_phys", "sub_inf"] },
    { id: "t_morozova", fullName: "Морозова Т.А.", position: "Учитель биологии и химии", subjects: ["sub_bio", "sub_chem", "sub_geo"] },
    { id: "t_sokolov", fullName: "Соколов И.Г.", position: "Учитель физкультуры", subjects: ["sub_pe", "sub_obzr"] },
    { id: "t_lebedeva", fullName: "Лебедева Н.К.", position: "Учитель технологии и искусств", subjects: ["sub_tech", "sub_art", "sub_mus"] },
  ];

  const planByClass: Record<string, Array<{ sub: string; teacher: string; room: string }>> = {
    c_5a: [
      { sub: "sub_math", teacher: "t_ivanova", room: "r_201" },
      { sub: "sub_rus", teacher: "t_petrova", room: "r_202" },
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_301" },
      { sub: "sub_hist", teacher: "t_smirnov", room: "r_302" },
      { sub: "sub_bio", teacher: "t_morozova", room: "r_401" },
    ],
    c_5b: [
      { sub: "sub_rus", teacher: "t_petrova", room: "r_203" },
      { sub: "sub_math", teacher: "t_ivanova", room: "r_204" },
      { sub: "sub_hist", teacher: "t_smirnov", room: "r_303" },
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_304" },
      { sub: "sub_geo", teacher: "t_morozova", room: "r_402" },
    ],
    c_6a: [
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_305" },
      { sub: "sub_hist", teacher: "t_smirnov", room: "r_306" },
      { sub: "sub_math", teacher: "t_ivanova", room: "r_205" },
      { sub: "sub_rus", teacher: "t_petrova", room: "r_206" },
      { sub: "sub_tech", teacher: "t_lebedeva", room: "r_105" },
    ],
    c_6b: [
      { sub: "sub_hist", teacher: "t_smirnov", room: "r_307" },
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_308" },
      { sub: "sub_bio", teacher: "t_morozova", room: "r_403" },
      { sub: "sub_math", teacher: "t_ivanova", room: "r_207" },
      { sub: "sub_rus", teacher: "t_petrova", room: "r_208" },
    ],
    c_9a: [
      { sub: "sub_phys", teacher: "t_volkov", room: "r_404" },
      { sub: "sub_chem", teacher: "t_morozova", room: "r_405" },
      { sub: "sub_lit", teacher: "t_petrova", room: "r_209" },
      { sub: "sub_inf", teacher: "t_volkov", room: "r_406" },
      { sub: "sub_alg", teacher: "t_ivanova", room: "r_209a" },
    ],
    c_7a: [
      { sub: "sub_alg", teacher: "t_ivanova", room: "r_201" },
      { sub: "sub_rus", teacher: "t_petrova", room: "r_202" },
      { sub: "sub_phys", teacher: "t_volkov", room: "r_404" },
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_301" },
      { sub: "sub_hist", teacher: "t_smirnov", room: "r_302" },
    ],
    c_7b: [
      { sub: "sub_rus", teacher: "t_petrova", room: "r_203" },
      { sub: "sub_alg", teacher: "t_ivanova", room: "r_204" },
      { sub: "sub_eng", teacher: "t_kuznetsova", room: "r_303" },
      { sub: "sub_phys", teacher: "t_volkov", room: "r_405" },
      { sub: "sub_bio", teacher: "t_morozova", room: "r_401" },
    ],
    c_8a: [
      { sub: "sub_phys", teacher: "t_volkov", room: "r_406" },
      { sub: "sub_chem", teacher: "t_morozova", room: "r_402" },
      { sub: "sub_alg", teacher: "t_ivanova", room: "r_205" },
      { sub: "sub_lit", teacher: "t_petrova", room: "r_206" },
      { sub: "sub_pe", teacher: "t_sokolov", room: "r_119" },
    ],
  };

  const firstSlots = ["s1_1", "s1_2", "s1_3", "s1_4", "s1_5"];
  const secondSlots = ["s2_1", "s2_2", "s2_3", "s2_4", "s2_5"];

  const lessons: Lesson[] = [];
  for (const cg of classGroups) {
    const items = planByClass[cg.id] ?? [];
    const slotList = cg.shiftId === "first" ? firstSlots : secondSlots;
    for (let day = 0; day < 5; day += 1) {
      for (let sIdx = 0; sIdx < slotList.length; sIdx += 1) {
        const item = items[(sIdx + day) % items.length]!;
        lessons.push({
          id: makeId("lesson"),
          classGroupId: cg.id,
          day,
          slotId: slotList[sIdx]!,
          subjectId: item.sub,
          teacherId: item.teacher,
          classroomId: item.room,
          note: "",
          mergedWithId: null,
        });
      }
    }
  }

  // Добавим явную совмещёнку: физкультура у 5А и 5Б в понедельник 6-м уроком
  const mergedA: Lesson = {
    id: "demo_merged_5a",
    classGroupId: "c_5a",
    day: 0,
    slotId: "s1_6",
    subjectId: "sub_pe",
    teacherId: "t_sokolov",
    classroomId: "r_119",
    note: "Совмещённый урок",
    mergedWithId: "demo_merged_5b",
  };
  const mergedB: Lesson = {
    id: "demo_merged_5b",
    classGroupId: "c_5b",
    day: 0,
    slotId: "s1_6",
    subjectId: "sub_pe",
    teacherId: "t_sokolov",
    classroomId: "r_119",
    note: "Совмещённый урок",
    mergedWithId: "demo_merged_5a",
  };
  lessons.push(mergedA, mergedB);

  // Добавим демонстрационную накладку по педагогу и кабинету (понедельник, 1 урок у 5А и 5Б)
  const conflictTarget = lessons.find((l) => l.classGroupId === "c_5b" && l.day === 0 && l.slotId === "s1_1");
  const conflictSource = lessons.find((l) => l.classGroupId === "c_5a" && l.day === 0 && l.slotId === "s1_1");
  if (conflictTarget && conflictSource) {
    conflictTarget.teacherId = conflictSource.teacherId;
    conflictTarget.classroomId = conflictSource.classroomId;
  }

  return {
    ...base,
    classGroups,
    teachers,
    lessons,
  };
}
