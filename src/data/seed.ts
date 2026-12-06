import { makeId } from "../lib/ids.ts";
import type {
  BellTemplate,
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

const MONDAY_SLOTS: LessonSlot[] = [
  { id: "s1_1", shiftId: "first", position: 1, start: "08:00", end: "08:40", label: "Разговоры о важном" },
  { id: "s1_2", shiftId: "first", position: 2, start: "08:50", end: "09:30" },
  { id: "s1_3", shiftId: "first", position: 3, start: "09:45", end: "10:25" },
  { id: "s1_4", shiftId: "first", position: 4, start: "10:40", end: "11:20" },
  { id: "s1_5", shiftId: "first", position: 5, start: "11:40", end: "12:20" },
  { id: "s1_6", shiftId: "first", position: 6, start: "12:25", end: "13:05" },
  { id: "s1_7", shiftId: "first", position: 7, start: "13:10", end: "13:50" },
  { id: "s2_1", shiftId: "second", position: 1, start: "13:15", end: "14:00" },
  { id: "s2_2", shiftId: "second", position: 2, start: "14:10", end: "14:55" },
  { id: "s2_3", shiftId: "second", position: 3, start: "15:05", end: "15:50" },
  { id: "s2_4", shiftId: "second", position: 4, start: "16:00", end: "16:45" },
  { id: "s2_5", shiftId: "second", position: 5, start: "16:55", end: "17:40" },
  { id: "s2_6", shiftId: "second", position: 6, start: "17:50", end: "18:35" },
];

const SHORT_SLOTS: LessonSlot[] = [
  { id: "s1_1", shiftId: "first", position: 1, start: "08:30", end: "09:05" },
  { id: "s1_2", shiftId: "first", position: 2, start: "09:15", end: "09:50" },
  { id: "s1_3", shiftId: "first", position: 3, start: "10:00", end: "10:35" },
  { id: "s1_4", shiftId: "first", position: 4, start: "10:45", end: "11:20" },
  { id: "s1_5", shiftId: "first", position: 5, start: "11:30", end: "12:05" },
  { id: "s1_6", shiftId: "first", position: 6, start: "12:15", end: "12:50" },
  { id: "s1_7", shiftId: "first", position: 7, start: "13:00", end: "13:35" },
  { id: "s2_1", shiftId: "second", position: 1, start: "12:15", end: "12:50" },
  { id: "s2_2", shiftId: "second", position: 2, start: "13:00", end: "13:35" },
  { id: "s2_3", shiftId: "second", position: 3, start: "13:45", end: "14:20" },
  { id: "s2_4", shiftId: "second", position: 4, start: "14:30", end: "15:05" },
  { id: "s2_5", shiftId: "second", position: 5, start: "15:15", end: "15:50" },
  { id: "s2_6", shiftId: "second", position: 6, start: "16:00", end: "16:35" },
];

function buildDefaultTemplates(): BellTemplate[] {
  return [
    {
      id: "tpl_standard",
      name: "Обычный день (45 мин)",
      description: "Стандартное расписание звонков первой и второй смены (5–11 классы).",
      slots: structuredClone(DEFAULT_SLOTS),
    },
    {
      id: "tpl_monday",
      name: "Понедельник (с классным часом)",
      description: "Первый слот 08:00–08:40 под «Разговоры о важном», далее уроки по 40 минут: 08:50–09:30, 09:45–10:25, 10:40–11:20, 11:40–12:20, 12:25–13:05, 13:10–13:50.",
      slots: structuredClone(MONDAY_SLOTS),
    },
    {
      id: "tpl_short",
      name: "Сокращённый день (35 мин)",
      description: "Предпраздничный или методический день: уроки по 35 минут.",
      slots: structuredClone(SHORT_SLOTS),
    },
  ];
}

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
      description: n === 119 ? "Большой спортивный зал" : n === 120 ? "Малый спортивный зал" : undefined,
    });
  }
  // 2 этаж: 201–209 + 209А (10 кабинетов)
  for (let n = 201; n <= 209; n += 1) {
    rooms.push({ id: `r_${n}`, name: String(n), floor: "2" });
  }
  rooms.push({ id: "r_209a", name: "209А", floor: "2", role: "Математика" });
  // 3 этаж: 301–309 (9 кабинетов)
  for (let n = 301; n <= 309; n += 1) {
    rooms.push({ id: `r_${n}`, name: String(n), floor: "3" });
  }
  // 4 этаж: 401–409 (9 кабинетов)
  for (let n = 401; n <= 409; n += 1) {
    rooms.push({
      id: `r_${n}`,
      name: String(n),
      floor: "4",
      role: n === 404 ? "Физика" : n === 405 ? "Химия" : n === 406 ? "Информатика" : undefined,
    });
  }
  return rooms; // 48 кабинетов
}

/**
 * Начальное пустое состояние для первого запуска сервера:
 * смены, шаблоны звонков, предметы и кабинеты готовы, уроков/классов/педагогов нет.
 */
export function createInitialState(): ScheduleState {
  return {
    schemaVersion: 3,
    meta: {
      schoolName: "Гимназия № 42",
      academicYear: "2026/2027",
      timezone: "Europe/Moscow",
      description: "Основное и среднее общее образование (5–11 классы, без начальной школы)",
    },
    shifts: structuredClone(DEFAULT_SHIFTS),
    slots: structuredClone(DEFAULT_SLOTS),
    bellConfigs: {
      first: {
        startTime: "08:30",
        lessonDuration: 45,
        breakDuration: 10,
        lessonsCount: 7,
        longBreaks: [
          { afterPosition: 2, durationMinutes: 15 },
          { afterPosition: 3, durationMinutes: 15 },
        ],
      },
      second: {
        startTime: "13:15",
        lessonDuration: 45,
        breakDuration: 10,
        lessonsCount: 6,
        longBreaks: [],
      },
    },
    templates: buildDefaultTemplates(),
    dayTemplates: {
      "0": "tpl_monday",
      "1": "tpl_standard",
      "2": "tpl_standard",
      "3": "tpl_standard",
      "4": "tpl_standard",
    },
    classGroups: [],
    teachers: [],
    classrooms: buildDefaultClassrooms(),
    subjects: structuredClone(DEFAULT_SUBJECTS),
    lessons: [],
    acknowledged: [],
    schoolDays: 5,
    activeDays: [0, 1, 2, 3, 4],
  };
}

/**
 * Демонстрационное расписание среднего и старшего звена (5–11 классы, 2 смены, без начальной школы).
 * Первая смена (как на бумажном листе): 5А–5Д, 7А–7Г, 9А–9Д, 10Ае/н, 10Агум, 10Б, 10В, 10Г, 11А–11Г (23 класса).
 * Вторая смена: 6А–6Г, 8А–8Г (8 классов).
 * Все уроки разведены по времени без случайных коллизий, кроме намеренных демонстрационных
 * пар накладок (понедельник, 1 урок у 5А и 5Б; вторник, 2 урок у 9А и 10Б) и одной совмещёнки (физкультура 5А + 5Б).
 */
export function createDemoState(): ScheduleState {
  const base = createInitialState();

  const classGroups: ClassGroup[] = [
    { id: "c_5a", name: "5А", shiftId: "first", order: 0, description: "Общеобразовательный" },
    { id: "c_5b", name: "5Б", shiftId: "first", order: 1, description: "Гуманитарный уклон" },
    { id: "c_5v", name: "5В", shiftId: "first", order: 2, description: "Вторая смена" },
    { id: "c_5g", name: "5Г", shiftId: "first", order: 3, description: "Вторая смена" },
    { id: "c_5d", name: "5Д", shiftId: "first", order: 4, description: "Вторая смена" },
    { id: "c_7a", name: "7А", shiftId: "first", order: 5, description: "Вторая смена" },
    { id: "c_7b", name: "7Б", shiftId: "first", order: 6, description: "Вторая смена" },
    { id: "c_7v", name: "7В", shiftId: "first", order: 7, description: "Вторая смена" },
    { id: "c_7g", name: "7Г", shiftId: "first", order: 8, description: "Вторая смена" },
    { id: "c_9a", name: "9А", shiftId: "first", order: 9, description: "Подготовка к ОГЭ" },
    { id: "c_9b", name: "9Б", shiftId: "first", order: 10, description: "Подготовка к ОГЭ" },
    { id: "c_9v", name: "9В", shiftId: "first", order: 11, description: "Подготовка к ОГЭ" },
    { id: "c_9g", name: "9Г", shiftId: "first", order: 12, description: "Подготовка к ОГЭ" },
    { id: "c_9d", name: "9Д", shiftId: "first", order: 13, description: "Подготовка к ОГЭ" },
    { id: "c_10ae", name: "10Ае/н", shiftId: "first", order: 14, description: "Естественно-научный профиль" },
    { id: "c_10ag", name: "10Агум", shiftId: "first", order: 15, description: "Гуманитарный профиль" },
    { id: "c_10b", name: "10Б", shiftId: "first", order: 16, description: "Технологический профиль" },
    { id: "c_10v", name: "10В", shiftId: "first", order: 17, description: "Социально-экономический профиль" },
    { id: "c_10g", name: "10Г", shiftId: "first", order: 18, description: "Универсальный профиль" },
    { id: "c_11a", name: "11А", shiftId: "first", order: 19, description: "Выпускной класс (ЕГЭ)" },
    { id: "c_11b", name: "11Б", shiftId: "first", order: 20, description: "Выпускной класс (ЕГЭ)" },
    { id: "c_11v", name: "11В", shiftId: "first", order: 21, description: "Выпускной класс (ЕГЭ)" },
    { id: "c_11g", name: "11Г", shiftId: "first", order: 22, description: "Выпускной класс (ЕГЭ)" },
    { id: "c_6a", name: "6А", shiftId: "second", order: 23, description: "Вторая смена" },
    { id: "c_6b", name: "6Б", shiftId: "second", order: 24, description: "Вторая смена" },
    { id: "c_6v", name: "6В", shiftId: "second", order: 25, description: "Вторая смена" },
    { id: "c_6g", name: "6Г", shiftId: "second", order: 26, description: "Вторая смена" },
    { id: "c_8a", name: "8А", shiftId: "second", order: 27, description: "Естественно-научный" },
    { id: "c_8b", name: "8Б", shiftId: "second", order: 28, description: "Вторая смена" },
    { id: "c_8v", name: "8В", shiftId: "second", order: 29, description: "Вторая смена" },
    { id: "c_8g", name: "8Г", shiftId: "second", order: 30, description: "Вторая смена" },
  ];

  const teachers: Teacher[] = [
    { id: "t_ivanova", fullName: "Иванова М.П.", position: "Учитель математики", description: "Высшая категория, кл. рук. 5А", subjects: ["sub_math", "sub_alg", "sub_geom"], defaultClassroomId: "r_201" },
    { id: "t_orlov", fullName: "Орлов К.С.", position: "Учитель алгебры и геометрии", description: "Профильная математика 9–11 кл.", subjects: ["sub_math", "sub_alg", "sub_geom"], defaultClassroomId: "r_209a" },
    { id: "t_petrova", fullName: "Петрова Е.В.", position: "Учитель русского языка", description: "Кл. рук. 5Б", subjects: ["sub_rus", "sub_lit"], defaultClassroomId: "r_202" },
    { id: "t_belova", fullName: "Белова А.Р.", position: "Учитель словесности", description: "Старшие классы", subjects: ["sub_rus", "sub_lit"], defaultClassroomId: "r_205" },
    { id: "t_smirnov", fullName: "Смирнов А.И.", position: "Учитель истории и общества", description: "Эксперт ЕГЭ", subjects: ["sub_hist", "sub_soc"], defaultClassroomId: "r_302" },
    { id: "t_kuznetsova", fullName: "Кузнецова О.С.", position: "Учитель английского языка", description: "Языковая лаборатория 301", subjects: ["sub_eng"], defaultClassroomId: "r_301" },
    { id: "t_volkov", fullName: "Волков Д.Н.", position: "Учитель физики и информатики", description: "Зав. лабораторией физики", subjects: ["sub_phys", "sub_inf"], defaultClassroomId: "r_404" },
    { id: "t_morozova", fullName: "Морозова Т.А.", position: "Учитель биологии и химии", description: "Хим.-биол. практикум", subjects: ["sub_bio", "sub_chem", "sub_geo"], defaultClassroomId: "r_401" },
    { id: "t_sokolov", fullName: "Соколов И.Г.", position: "Учитель физкультуры и ОБЗР", description: "Большой спортзал", subjects: ["sub_pe", "sub_obzr"], defaultClassroomId: "r_119" },
    { id: "t_lebedeva", fullName: "Лебедева Н.К.", position: "Учитель технологии и искусств", description: "Проектные мастерские", subjects: ["sub_tech", "sub_art", "sub_mus"], defaultClassroomId: "r_105" },
    { id: "t_gromov", fullName: "Громов П.С.", position: "Учитель математики", description: "Алгебра и начала анализа", subjects: ["sub_math", "sub_alg"], defaultClassroomId: "r_203" },
    { id: "t_zhukova", fullName: "Жукова Л.В.", position: "Учитель русского языка", description: "Словесность", subjects: ["sub_rus", "sub_lit"], defaultClassroomId: "r_204" },
    { id: "t_egorova", fullName: "Егорова Н.Д.", position: "Учитель английского языка", description: "Языковая лаборатория", subjects: ["sub_eng"], defaultClassroomId: "r_302" },
    { id: "t_kovalev", fullName: "Ковалёв В.М.", position: "Учитель истории", description: "История и обществознание", subjects: ["sub_hist", "sub_soc"], defaultClassroomId: "r_303" },
    { id: "t_lebedev", fullName: "Лебедев А.О.", position: "Учитель физики", description: "Лаборатория физики", subjects: ["sub_phys"], defaultClassroomId: "r_407" },
    { id: "t_nikolaeva", fullName: "Николаева С.Г.", position: "Учитель химии", description: "Хим.-биол. практикум", subjects: ["sub_chem", "sub_bio"], defaultClassroomId: "r_402" },
    { id: "t_frolov", fullName: "Фролов Д.И.", position: "Учитель информатики", description: "Кабинет информатики", subjects: ["sub_inf"], defaultClassroomId: "r_408" },
    { id: "t_sheveleva", fullName: "Шевелина И.А.", position: "Учитель биологии", description: "Биология и география", subjects: ["sub_bio", "sub_geo"], defaultClassroomId: "r_403" },
    { id: "t_cherkasov", fullName: "Черкасов М.Л.", position: "Учитель географии", description: "География", subjects: ["sub_geo"], defaultClassroomId: "r_304" },
    { id: "t_aksenova", fullName: "Аксенова О.Н.", position: "Учитель обществознания", description: "Обществознание", subjects: ["sub_soc"], defaultClassroomId: "r_305" },
    { id: "t_vlasov", fullName: "Власов Е.К.", position: "Учитель технологии", description: "Проектные мастерские", subjects: ["sub_tech"], defaultClassroomId: "r_106" },
    { id: "t_mironova", fullName: "Миронова К.В.", position: "Учитель ИЗО и музыки", description: "Искусства", subjects: ["sub_art", "sub_mus"], defaultClassroomId: "r_107" },
    { id: "t_baranov", fullName: "Баранов Р.Ю.", position: "Учитель физкультуры", description: "Малый спортзал", subjects: ["sub_pe"], defaultClassroomId: "r_120" },
    { id: "t_sorokina", fullName: "Сорокина Д.П.", position: "Учитель ОБЗР", description: "ОБЗР", subjects: ["sub_obzr"], defaultClassroomId: "r_108" },
  ];

  const defaultTeacherBySub: Record<string, string> = {
    sub_math: "t_ivanova",
    sub_alg: "t_orlov",
    sub_geom: "t_orlov",
    sub_rus: "t_petrova",
    sub_lit: "t_belova",
    sub_eng: "t_kuznetsova",
    sub_hist: "t_smirnov",
    sub_soc: "t_smirnov",
    sub_phys: "t_volkov",
    sub_inf: "t_volkov",
    sub_bio: "t_morozova",
    sub_chem: "t_morozova",
    sub_pe: "t_sokolov",
    sub_obzr: "t_sokolov",
  };
  base.subjects = base.subjects.map((s) => ({
    ...s,
    defaultTeacherId: defaultTeacherBySub[s.id],
  }));

  // Пул уроков для первой смены: 24 уникальных педагога и 24 уникальных кабинета,
  // чтобы 23 класса первой смены в каждый слот получали разные педагога и кабинеты (без случайных накладок).
  const firstRoomIds = [
    "r_201", "r_202", "r_203", "r_204", "r_205", "r_206", "r_207", "r_208", "r_209", "r_209a",
    "r_301", "r_302", "r_303", "r_304", "r_305", "r_306", "r_307", "r_308", "r_309",
    "r_401", "r_402", "r_403", "r_404", "r_405",
  ];
  const firstSubjects = [
    "sub_math", "sub_rus", "sub_eng", "sub_hist", "sub_phys", "sub_bio",
    "sub_alg", "sub_lit", "sub_geom", "sub_soc", "sub_geo", "sub_chem",
    "sub_inf", "sub_pe", "sub_tech", "sub_art", "sub_mus", "sub_obzr",
  ];
  const firstPool = teachers.slice(0, 24).map((t, i) => ({
    sub: firstSubjects[i % firstSubjects.length]!,
    teacher: t.id,
    room: firstRoomIds[i % firstRoomIds.length]!,
  }));

  // Пул для второй смены: 10 уникальных педагогов и кабинетов для 8 классов.
  const secondRoomIds = ["r_206", "r_207", "r_208", "r_209", "r_209a", "r_306", "r_307", "r_308", "r_406", "r_407"];
  const secondPool = teachers.slice(0, 10).map((t, i) => ({
    sub: firstSubjects[(i + 6) % firstSubjects.length]!,
    teacher: t.id,
    room: secondRoomIds[i % secondRoomIds.length]!,
  }));

  const firstClasses = classGroups.filter((c) => c.shiftId === "first");
  const secondClasses = classGroups.filter((c) => c.shiftId === "second");
  const firstSlots = ["s1_1", "s1_2", "s1_3", "s1_4", "s1_5"];
  const secondSlots = ["s2_1", "s2_2", "s2_3", "s2_4", "s2_5"];

  const lessons: Lesson[] = [];

  for (let day = 0; day < 5; day += 1) {
    for (let sIdx = 0; sIdx < firstSlots.length; sIdx += 1) {
      for (let cIdx = 0; cIdx < firstClasses.length; cIdx += 1) {
        const cg = firstClasses[cIdx]!;
        const item = firstPool[(cIdx + sIdx + day) % firstPool.length]!;
        lessons.push({
          id: makeId("lesson"),
          classGroupId: cg.id,
          day,
          slotId: firstSlots[sIdx]!,
          subjectId: item.sub,
          teacherId: item.teacher,
          classroomId: item.room,
          note: "",
          mergedWithId: null,
        });
      }
    }

    for (let sIdx = 0; sIdx < secondSlots.length; sIdx += 1) {
      for (let cIdx = 0; cIdx < secondClasses.length; cIdx += 1) {
        const cg = secondClasses[cIdx]!;
        const item = secondPool[(cIdx + sIdx + day) % secondPool.length]!;
        lessons.push({
          id: makeId("lesson"),
          classGroupId: cg.id,
          day,
          slotId: secondSlots[sIdx]!,
          subjectId: item.sub,
          teacherId: item.teacher,
          classroomId: item.room,
          note: "",
          mergedWithId: null,
        });
      }
    }
  }

  // Явная совмещёнка: физкультура у 5А и 5Б в понедельник 6-м уроком (13:15–14:00, большой спортзал 119)
  const mergedA: Lesson = {
    id: "demo_merged_5a",
    classGroupId: "c_5a",
    day: 0,
    slotId: "s1_6",
    subjectId: "sub_pe",
    teacherId: "t_sokolov",
    classroomId: "r_119",
    note: "Совмещёнка в большом зале",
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
    note: "Совмещёнка в большом зале",
    mergedWithId: "demo_merged_5a",
  };
  lessons.push(mergedA, mergedB);

  // Явно добавим ещё одну показательную пару накладок во вторник (day = 1),
  // чтобы даже если в понедельник первый урок перетянут в другую ячейку, пример накладки оставался на виду.
  const conflictTarget = lessons.find((l) => l.classGroupId === "c_5b" && l.day === 0 && l.slotId === "s1_1");
  const conflictSource = lessons.find((l) => l.classGroupId === "c_5a" && l.day === 0 && l.slotId === "s1_1");
  if (conflictTarget && conflictSource) {
    conflictTarget.subjectId = conflictSource.subjectId;
    conflictTarget.teacherId = conflictSource.teacherId;
    conflictTarget.classroomId = conflictSource.classroomId;
  }
  const conflictTargetTue = lessons.find((l) => l.classGroupId === "c_9a" && l.day === 1 && l.slotId === "s1_2");
  const conflictSourceTue = lessons.find((l) => l.classGroupId === "c_10b" && l.day === 1 && l.slotId === "s1_2");
  if (conflictTargetTue && conflictSourceTue) {
    conflictTargetTue.subjectId = conflictSourceTue.subjectId;
    conflictTargetTue.teacherId = conflictSourceTue.teacherId;
    conflictTargetTue.classroomId = conflictSourceTue.classroomId;
  }

  const classDaySlotCounts: Record<string, number> = {};
  for (let d = 0; d < 5; d += 1) {
    for (const cg of firstClasses) {
      // Как на фото: 5, 7 и 10 параллели — 7 уроков, 9 и 11 параллели — 6 уроков.
      classDaySlotCounts[`${cg.id}|${d}`] = cg.name.startsWith("9") || cg.name.startsWith("11") ? 6 : 7;
    }
    for (const cg of secondClasses) classDaySlotCounts[`${cg.id}|${d}`] = 6;
  }

  return {
    ...base,
    classGroups,
    teachers,
    lessons,
    classDaySlotCounts,
  };
}
