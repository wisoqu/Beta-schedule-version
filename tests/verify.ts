import assert from "node:assert/strict";
import { createDemoState } from "../src/data/seed.ts";
import { buildContext, detectConflicts, partitionConflicts } from "../src/lib/conflicts.ts";
import { planMove } from "../src/lib/moves.ts";
import { scheduleReducer, type History } from "../src/lib/actions.ts";
import { buildClassIcs } from "../src/lib/ics.ts";
import {
  buildClassroomSuggestions,
  generateClassNames,
  generateClassroomNames,
  getClassroomFloor,
  parseAndApplyDictionaries,
  serializeDictionaries,
  sortClassroomsNaturally,
} from "../src/lib/dictionaries.ts";
import {
  formatTimeMaskInput,
  getActiveDays,
  normalizeTimeMaskOnBlur,
  recalculateShiftSlots,
  resetSingleSlotToGlobal,
  resolveTemplateForContext,
  updateSlotWithCascade,
  validateBellSchedule,
} from "../src/lib/bells.ts";
import {
  clearLessonsForDay,
  copyClassToClass,
  copyParallelToParallel,
  detectClassDayWindows,
  getVisibleSlotCountForClassDay,
} from "../src/lib/classSlots.ts";
import { ensureTemplates } from "../src/lib/templates.ts";
import {
  buildPrintSheets,
  chunkColumnsUniformly,
  compactTeacherName,
  formatPrintRange,
  formatPrintTime,
  formatRuDayMonth,
  photoTitleForSheet,
  shiftShortName,
} from "../src/lib/printLayout.ts";
import { gradeTitle, groupClassesByGrade } from "../src/lib/parallelBlocks.ts";
import { effectiveSlotsForDay } from "../src/lib/templates.ts";
import { formatWeekRange, initialCalendarPosition } from "../src/lib/dates.ts";
import { CURRENT_SCHEMA_VERSION, migrateScheduleState } from "../shared/migrate.mjs";
import type { Lesson, ScheduleState } from "../src/types.ts";

let passed = 0;

function step(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

/** Минимальное расписание для точечных проверок. */
function tinyState(): ScheduleState {
  const slots = [
    { id: "s1", shiftId: "first", position: 1, start: "08:30", end: "09:15" },
    { id: "s2", shiftId: "first", position: 2, start: "09:25", end: "10:10" },
    { id: "s3", shiftId: "first", position: 3, start: "12:50", end: "13:35" },
    { id: "t1", shiftId: "second", position: 1, start: "13:00", end: "13:45" },
  ];
  return {
    meta: { schoolName: "Тестовая школа", academicYear: "2026/2027" },
    shifts: [
      { id: "first", name: "Первая смена", order: 0 },
      { id: "second", name: "Вторая смена", order: 1 },
    ],
    slots,
    classGroups: [
      { id: "c1", name: "5А", shiftId: "first", order: 0 },
      { id: "c2", name: "5Б", shiftId: "first", order: 1 },
      { id: "c3", name: "9А", shiftId: "second", order: 2 },
    ],
    teachers: [{ id: "te1", fullName: "Иванова М.П.", subjects: ["sub1"] }],
    classrooms: [{ id: "r1", name: "101" }],
    subjects: [{ id: "sub1", name: "Математика", shortName: "Матем." }],
    lessons: [],
    acknowledged: [],
    schoolDays: 5,
  };
}

function lesson(state: ScheduleState, patch: Partial<Lesson>): Lesson {
  return {
    id: `l_${Math.random().toString(36).slice(2, 8)}`,
    classGroupId: "c1",
    day: 0,
    slotId: "s1",
    subjectId: "sub1",
    teacherId: "te1",
    classroomId: "r1",
    note: "",
    mergedWithId: null,
    ...patch,
  };
}

console.log("\nПроверка логики расписания");

step("демо-расписание связано со справочниками", () => {
  const state = createDemoState();
  const classIds = new Set(state.classGroups.map((c) => c.id));
  const teacherIds = new Set(state.teachers.map((t) => t.id));
  const roomIds = new Set(state.classrooms.map((c) => c.id));
  const subjectIds = new Set(state.subjects.map((s) => s.id));
  const slotIds = new Set(state.slots.map((s) => s.id));
  assert.ok(state.lessons.length > 100, "демо должно содержать много уроков");
  for (const item of state.lessons) {
    assert.ok(classIds.has(item.classGroupId), "неизвестный класс");
    assert.ok(teacherIds.has(item.teacherId), "неизвестный педагог");
    assert.ok(roomIds.has(item.classroomId), "неизвестный кабинет");
    assert.ok(subjectIds.has(item.subjectId), "неизвестный предмет");
    assert.ok(slotIds.has(item.slotId), "неизвестный слот");
  }
});

step("демо содержит совмещёнку", () => {
  const state = createDemoState();
  const merged = state.lessons.filter((l) => l.mergedWithId);
  assert.equal(merged.length, 2, "ожидается пара уроков совмещёнки");
  assert.equal(merged[0]?.mergedWithId, merged[1]?.id);
  assert.notEqual(merged[0]?.classGroupId, merged[1]?.classGroupId);
});

step("демо содержит накладки педагога и кабинета", () => {
  const state = createDemoState();
  const conflicts = detectConflicts(buildContext(state));
  const types = new Set(conflicts.map((c) => c.type));
  assert.ok(types.has("teacher"), "нужна накладка по педагогу");
  assert.ok(types.has("classroom"), "нужна накладка по кабинету");
});

step("совмещёнка не считается накладкой", () => {
  const state = createDemoState();
  const conflicts = detectConflicts(buildContext(state));
  const mergedPairs = new Set<string>();
  for (const item of state.lessons) {
    if (item.mergedWithId) mergedPairs.add([item.id, item.mergedWithId].sort().join("|"));
  }
  for (const conflict of conflicts) {
    const key = [...conflict.lessonIds].sort().join("|");
    assert.ok(!mergedPairs.has(key), "пара совмещёнки попала в накладки");
  }
});

step("накладка возникает только при пересечении по времени", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "", classroomId: "" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s2", teacherId: "", classroomId: "" }),
  ];
  const conflicts = detectConflicts(buildContext(state));
  assert.equal(conflicts.length, 0, "уроки в разное время не конфликтуют");
});

step("пересечение смен по времени считается накладкой", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s3", teacherId: "te1", classroomId: "" }),
    lesson(state, { id: "b", classGroupId: "c3", slotId: "t1", teacherId: "te1", classroomId: "" }),
  ];
  const conflicts = detectConflicts(buildContext(state));
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.type, "teacher");
});

step("занятый кабинет даёт накладку", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "", classroomId: "r1" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "", classroomId: "r1" }),
  ];
  const conflicts = detectConflicts(buildContext(state));
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.type, "classroom");
});

step("отметка «это не ошибка» убирает накладку из активных", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "", classroomId: "r1" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "", classroomId: "r1" }),
  ];
  const conflicts = detectConflicts(buildContext(state));
  const key = conflicts[0]?.key ?? "";
  const { active, acknowledged } = partitionConflicts(conflicts, [key]);
  assert.equal(active.length, 0);
  assert.equal(acknowledged.length, 1);
});

step("перенос на занятую ячейку меняет уроки местами", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "te1", classroomId: "r1" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "", classroomId: "" }),
  ];
  const plan = planMove(state, "a", { classGroupId: "c2", slotId: "s1", day: 0 });
  assert.ok(plan.ok, "перенос должен быть разрешён");
  const assignments = new Map(plan.ok ? plan.changes.map((c) => [c.lessonId, c]) : []);
  assert.equal(assignments.get("a")?.classGroupId, "c2");
  assert.equal(assignments.get("b")?.classGroupId, "c1");
});

step("перенос совмещёнки двигает оба урока", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "te1", classroomId: "r1", mergedWithId: "b" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "te1", classroomId: "r1", mergedWithId: "a" }),
  ];
  const plan = planMove(state, "a", { classGroupId: "c1", slotId: "s2", day: 0 });
  assert.ok(plan.ok);
  const assignments = new Map(plan.ok ? plan.changes.map((c) => [c.lessonId, c]) : []);
  assert.equal(assignments.get("a")?.slotId, "s2");
  assert.equal(assignments.get("b")?.slotId, "s2");
  assert.equal(assignments.get("a")?.classGroupId, "c1");
  assert.equal(assignments.get("b")?.classGroupId, "c2");
});

step("перенос блокируется, если в целевой ячейке чужая совмещёнка", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "x", classGroupId: "c1", slotId: "s2", teacherId: "te1", classroomId: "r1", mergedWithId: "y" }),
    lesson(state, { id: "y", classGroupId: "c2", slotId: "s2", teacherId: "te1", classroomId: "r1", mergedWithId: "x" }),
    lesson(state, { id: "z", classGroupId: "c1", slotId: "s1", teacherId: "te1", classroomId: "r1" }),
  ];
  const plan = planMove(state, "z", { classGroupId: "c1", slotId: "s2", day: 0 });
  assert.equal(plan.ok, false);
  if (!plan.ok) assert.equal(plan.reason, "merged-occupied");
});

step("перенос между сменами запрещён", () => {
  const state = tinyState();
  state.lessons = [lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "te1", classroomId: "r1" })];
  const plan = planMove(state, "a", { classGroupId: "c3", slotId: "s1", day: 0 });
  assert.equal(plan.ok, false);
  if (!plan.ok) assert.equal(plan.reason, "shift-mismatch");
});

step("история изменений поддерживает отмену и повтор", () => {
  const state = tinyState();
  let history: History = { past: [], present: state, future: [] };
  const newLesson = lesson(state, { id: "n1", classGroupId: "c1", slotId: "s1" });
  history = scheduleReducer(history, { type: "lesson/add", lesson: newLesson });
  assert.equal(history.present.lessons.length, 1);
  history = scheduleReducer(history, { type: "undo" });
  assert.equal(history.present.lessons.length, 0);
  history = scheduleReducer(history, { type: "redo" });
  assert.equal(history.present.lessons.length, 1);
});

step("изменение совмещённого урока синхронизирует пару", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "te1", classroomId: "r1", mergedWithId: "b" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "te1", classroomId: "r1", mergedWithId: "a" }),
  ];
  let history: History = { past: [], present: state, future: [] };
  history = scheduleReducer(history, {
    type: "lesson/update",
    id: "a",
    patch: { teacherId: "", classroomId: "" },
  });
  const partner = history.present.lessons.find((l) => l.id === "b");
  assert.equal(partner?.teacherId, "");
  assert.equal(partner?.classroomId, "");
});

step("удаление класса убирает его уроки", () => {
  const state = tinyState();
  state.lessons = [
    lesson(state, { id: "a", classGroupId: "c1", slotId: "s1" }),
    lesson(state, { id: "b", classGroupId: "c2", slotId: "s1" }),
  ];
  let history: History = { past: [], present: state, future: [] };
  history = scheduleReducer(history, { type: "classGroup/remove", id: "c1" });
  assert.equal(history.present.lessons.length, 1);
  assert.equal(history.present.lessons[0]?.classGroupId, "c2");
});

step("календарный файл содержит еженедельное правило", () => {
  const state = createDemoState();
  const classGroup = state.classGroups[0];
  assert.ok(classGroup);
  const ics = buildClassIcs(state, classGroup.id);
  assert.ok(ics.includes("BEGIN:VCALENDAR"));
  assert.ok(ics.includes("RRULE:FREQ=WEEKLY;BYDAY="));
  assert.ok(ics.includes("END:VCALENDAR"));
});

step("кабинеты гимназии и должности доступны в модели", () => {
  const state = createDemoState();
  for (const name of ["101", "120", "201", "209", "209А", "309", "409"]) assert.ok(state.classrooms.some(room => room.name === name), name);
  assert.equal(state.classrooms.length, 48);
  assert.equal(state.meta.schoolName, "Гимназия № 42");
});

step("разовая отмена совмещёнки синхронизируется и попадает в ICS", () => {
  const state = tinyState();
  state.lessons = [lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", mergedWithId: "b" }), lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", mergedWithId: "a" })];
  const history = scheduleReducer({ past: [], present: state, future: [] }, {type: "lesson/update", id: "a", patch: {cancelledDates: ["2026-12-07"]}});
  assert.deepEqual(history.present.lessons[1]?.cancelledDates, ["2026-12-07"]);
  assert.match(buildClassIcs(history.present, "c1"), /EXDATE(?:;TZID=[^:]+)?:20261207T/);
});

step("объединение занятых ячеек и разделение сохраняет оба урока", () => {
  const state = tinyState();
  state.lessons = [lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", teacherId: "te1" }), lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", teacherId: "te2" })];
  let history: History = {past: [], present: state, future: []};
  history = scheduleReducer(history, {type: "lesson/merge", id:"a", partnerClassId:"c2"});
  assert.equal(history.present.lessons.length,2);
  assert.equal(history.present.lessons[1]?.mergedWithId,"a");
  assert.equal(history.present.lessons[1]?.teacherId,"te1");
  history = scheduleReducer(history, {type:"lesson/unmerge",id:"a"});
  assert.equal(history.present.lessons.length,2);
  assert.equal(history.present.lessons[1]?.mergedWithId,null);
});

step("перенос совмещёнки не меняет её классы", () => {
  const state = tinyState();
  state.lessons = [lesson(state, { id: "a", classGroupId: "c1", slotId: "s1", mergedWithId: "b" }), lesson(state, { id: "b", classGroupId: "c2", slotId: "s1", mergedWithId: "a" })];
  const plan = planMove(state, "b", {classGroupId:"c2",slotId:"s2",day:0});
  assert.ok(plan.ok);
  assert.equal(plan.changes.find(c=>c.lessonId==="a")?.classGroupId,"c1");
  assert.equal(plan.changes.find(c=>c.lessonId==="b")?.classGroupId,"c2");
});

step("разовая замена сохраняется в календаре и в совмещённом уроке", () => {
  const state=tinyState(); state.lessons=[lesson(state,{id:"a",classGroupId:"c1",slotId:"s1",mergedWithId:"b"}),lesson(state,{id:"b",classGroupId:"c2",slotId:"s1",mergedWithId:"a"})];
  const overrides={"2026-12-07":{teacherId:"te2"}};
  const result=scheduleReducer({past:[],present:state,future:[]},{type:"lesson/update",id:"a",patch:{overrides}});
  assert.deepEqual(result.present.lessons[1]?.overrides,overrides);
  const ics=buildClassIcs(result.present,"c1"); assert.match(ics,/EXDATE(?:;TZID=[^:]+)?:20261207T/); assert.match(ics,/UID:a-2026-12-07@beta-schedule/);
});

step("смена класса с уроками не оставляет уроки в старой смене", () => {
  const state=tinyState();state.lessons=[lesson(state,{id:"a",classGroupId:"c1",slotId:"s1"})];
  const history: History={past:[],present:state,future:[]};
  const result=scheduleReducer(history,{type:"classGroup/update",id:"c1",patch:{shiftId:"second"}});
  assert.equal(result,history);
});

step("Этап 1: естественная сортировка кабинетов (2, 10, 101, 209, 209А)", () => {
  const unsorted = [
    { id: "1", name: "209А" },
    { id: "2", name: "10" },
    { id: "3", name: "101" },
    { id: "4", name: "2" },
    { id: "5", name: "209" },
  ];
  assert.deepEqual(
    sortClassroomsNaturally(unsorted).map((x) => x.name),
    ["2", "10", "101", "209", "209А"],
  );
  assert.equal(getClassroomFloor({ name: "209А", floor: undefined }), "2");
  assert.equal(getClassroomFloor({ name: "10", floor: undefined }), "");
});

step("Этап 1: генераторы параллелей классов и диапазонов кабинетов", () => {
  const classes = generateClassNames(5, 6, "А", "В");
  assert.deepEqual(classes, ["5А", "5Б", "5В", "6А", "6Б", "6В"]);
  const rooms = generateClassroomNames({ from: 208, to: 209, suffixes: ["", "А"] });
  assert.deepEqual(rooms, ["208", "208А", "209", "209А"]);
});

step("Этап 1: подсказки кабинетов поднимают свободные и основной кабинет учителя наверх", () => {
  const state = tinyState();
  state.classrooms = [
    { id: "r_101", name: "101" },
    { id: "r_205", name: "205" },
    { id: "r_102", name: "102" },
  ];
  state.teachers = [{ id: "te1", fullName: "Иванова М.П.", subjects: ["sub1"], defaultClassroomId: "r_205" }];
  // Занимаем 101 на первом уроке у 5Б
  state.lessons = [lesson(state, { id: "busy1", classGroupId: "c2", slotId: "s1", classroomId: "r_101" })];

  const suggestions = buildClassroomSuggestions({
    state,
    day: 0,
    slotId: "s1",
    teacherId: "te1",
  });
  // Первым должен быть основной свободный кабинет учителя (205), затем свободный 102, затем занятый 101
  assert.deepEqual(suggestions.map((s) => s.classroom.name), ["205", "102", "101"]);
  assert.equal(suggestions[2]?.busy, true);
  assert.match(suggestions[2]?.occupiedBy[0] ?? "", /5Б/);
});

step("Этап 1: миграция схемы сохраняет старые уроки и сортирует кабинеты", () => {
  const legacy = tinyState();
  delete legacy.schemaVersion;
  legacy.classrooms = [{ id: "r2", name: "209А" }, { id: "r1", name: "101" }];
  legacy.lessons = [lesson(legacy, { id: "l1" })];
  const migrated = migrateScheduleState(legacy) as ScheduleState;
  assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.deepEqual(migrated.classrooms.map((c) => c.name), ["101", "209А"]);
  assert.equal(migrated.classrooms[1]?.floor, "2");
  assert.equal(migrated.lessons.length, 1);
});

step("Этап 1: экспорт и импорт справочников в JSON (merge без потери уроков)", () => {
  const source = createDemoState();
  const json = serializeDictionaries(source);
  const target = tinyState();
  target.lessons = [lesson(target, { id: "keep_me", classGroupId: "c1" })];
  const res = parseAndApplyDictionaries(target, json, "merge");
  assert.ok(res.ok);
  assert.equal(res.next.lessons.length, 1, "существующий урок сохранён при merge-импорте");
  assert.ok(res.next.classrooms.length >= 48, "кабинеты импортированы");
  assert.ok(res.next.subjects.some((s) => s.defaultTeacherId), "привязка учителя по умолчанию сохранена");
});

step("Этап 2.1: гибкая учебная неделя (Пн–Вс, 5/6/7 дней и произвольный набор, экспорт Вс в ICS)", () => {
  const state = tinyState();
  let h: History = { past: [], present: state, future: [] };
  h = scheduleReducer(h, { type: "schoolDays/update", days: 7 });
  assert.deepEqual(getActiveDays(h.present), [0, 1, 2, 3, 4, 5, 6]);

  // Произвольный набор Пн, Вт, Ср, Пт, Вс (без Чт и Сб)
  h = scheduleReducer(h, { type: "activeDays/update", activeDays: [6, 2, 0, 1, 4] });
  assert.deepEqual(getActiveDays(h.present), [0, 1, 2, 4, 6]);

  // Урок в воскресенье экспортируется в ICS с кодом BYDAY=SU
  h = scheduleReducer(h, {
    type: "lesson/add",
    lesson: lesson(h.present, { id: "sun_1", classGroupId: "c1", day: 6, slotId: "s1" }),
  });
  const ics = buildClassIcs(h.present, "c1");
  assert.ok(ics.includes("BYDAY=SU"), "ICS должен поддерживать воскресенье (BYDAY=SU)");
});

step("Этап 2.2: двухуровневый пересчёт звонков сохраняет ручные правки и поддерживает сброс слота", () => {
  const existing = [
    { id: "s1", shiftId: "first", position: 1, start: "08:00", end: "08:40", manual: true },
    { id: "s2", shiftId: "first", position: 2, start: "08:50", end: "09:35" },
    { id: "s3", shiftId: "first", position: 3, start: "09:50", end: "10:35" },
  ];
  const cfg = {
    startTime: "08:30",
    lessonDuration: 40,
    breakDuration: 10,
    lessonsCount: 4,
    longBreaks: [{ afterPosition: 2, durationMinutes: 20 }],
  };
  const rebuilt = recalculateShiftSlots({
    shiftId: "first",
    config: cfg,
    existingSlots: existing,
  });
  assert.equal(rebuilt.length, 4, "добавлен 4-й слот по lessonsCount");
  assert.equal(rebuilt[0]?.start, "08:00", "ручной 1-й слот сохранил начало 08:00");
  assert.equal(rebuilt[0]?.end, "08:40", "ручной 1-й слот сохранил конец 08:40");
  assert.equal(rebuilt[1]?.start, "08:50", "2-й слот оттолкнулся от конца ручного + 10 мин");
  assert.equal(rebuilt[1]?.end, "09:30", "2-й слот пересчитан на 40 мин");
  assert.equal(rebuilt[2]?.start, "09:50", "после 2-го слота учтена большая перемена 20 мин");

  // Точечный сброс ручной правки 1-го слота возвращает его к глобальному 08:30–09:10
  const afterReset = resetSingleSlotToGlobal({
    shiftId: "first",
    position: 1,
    config: cfg,
    slots: rebuilt,
  });
  const firstAfterReset = afterReset.find((s) => s.position === 1);
  assert.equal(firstAfterReset?.manual, undefined);
  assert.equal(firstAfterReset?.start, "08:30");
  assert.equal(firstAfterReset?.end, "09:10");
});

step("Этап 2.2: живая валидация отличает ошибку наложения внутри смены от предупреждения стыка смен", () => {
  const shifts = [
    { id: "first", name: "Первая смена" },
    { id: "second", name: "Вторая смена" },
  ];
  const crossShiftSlots = [
    { id: "s1", shiftId: "first", position: 1, start: "13:00", end: "13:45" },
    { id: "t1", shiftId: "second", position: 1, start: "13:15", end: "14:00" },
  ];
  const issues1 = validateBellSchedule(crossShiftSlots, shifts);
  assert.equal(issues1.filter((i) => i.severity === "error").length, 0, "стык смен не должен быть ошибкой");
  assert.equal(issues1.filter((i) => i.severity === "warning").length, 1, "стык смен даёт предупреждение");

  const brokenSlots = [
    { id: "s1", shiftId: "first", position: 1, start: "09:00", end: "08:45" },
    { id: "s2", shiftId: "first", position: 2, start: "09:10", end: "09:55" },
    { id: "s3", shiftId: "first", position: 3, start: "09:40", end: "10:25" },
  ];
  const issues2 = validateBellSchedule(brokenSlots, shifts);
  assert.ok(issues2.filter((i) => i.severity === "error").length >= 2, "обнаружены ошибки end<=start и наложения");
});

step("Этап 2.2 и 4: приоритет шаблонов (глобально → день → параллель → класс), каскадный сдвиг и маска ЧЧ:ММ", () => {
  const state = createDemoState();
  const templates = ensureTemplates(state);
  state.dayTemplates = { "0": "tpl_standard" };
  state.gradeTemplates = { "5": "tpl_monday" };
  state.classTemplates = { c_5b: "tpl_short" };

  assert.equal(resolveTemplateForContext(state, templates, 0, "c_9a")?.id, "tpl_standard");
  assert.equal(resolveTemplateForContext(state, templates, 0, "c_5a")?.id, "tpl_monday");
  assert.equal(resolveTemplateForContext(state, templates, 0, "c_5b")?.id, "tpl_short");

  // Каскадный сдвиг следующих уроков при изменении конца 1-го урока на +5 мин
  const shifted = updateSlotWithCascade({
    slots: [
      { id: "a", shiftId: "first", position: 1, start: "08:30", end: "09:15" },
      { id: "b", shiftId: "first", position: 2, start: "09:25", end: "10:10" },
    ],
    shiftId: "first",
    position: 1,
    patch: { end: "09:20" },
    cascade: true,
  });
  assert.equal(shifted[0]?.manual, true);
  assert.equal(shifted[1]?.start, "09:30");
  assert.equal(shifted[1]?.end, "10:15");

  assert.equal(formatTimeMaskInput("0830"), "08:30");
  assert.equal(normalizeTimeMaskOnBlur("8:5"), "08:05");
});

step("Этап 3: разное число уроков у классов (5 у 5А и 8 у 10А), окна и копирование класс/параллель/очистка", () => {
  const state = tinyState();
  state.classGroups.push(
    { id: "c_10a", name: "10А", shiftId: "first", order: 2 },
    { id: "c_6a", name: "6А", shiftId: "first", order: 3 },
    { id: "c_6b", name: "6Б", shiftId: "first", order: 4 },
  );
  let h: History = { past: [], present: state, future: [] };

  // Выставляем 5 уроков у 5А (c1) и 8 уроков у 10А (c_10a) — слоты 4..8 должны автоматически достроиться
  h = scheduleReducer(h, { type: "classSlots/set", classGroupId: "c1", day: 0, count: 5, scope: "class" });
  h = scheduleReducer(h, { type: "classSlots/set", classGroupId: "c_10a", day: 0, count: 8, scope: "class" });

  const firstSlots = h.present.slots.filter((s) => s.shiftId === "first");
  assert.equal(firstSlots.length, 8, "смена автоматически расширилась до 8 слотов для 10А");
  assert.equal(
    getVisibleSlotCountForClassDay({ state: h.present, classGroupId: "c1", day: 0, shiftSlots: firstSlots }),
    5,
  );
  assert.equal(
    getVisibleSlotCountForClassDay({ state: h.present, classGroupId: "c_10a", day: 0, shiftSlots: firstSlots }),
    8,
  );

  // Проверка «окна»: уроки на 1-м и 3-м слоте у c1 дают ровно 1 окно на s2, а пустой хвост 4..5 окном НЕ считается
  h = scheduleReducer(h, {
    type: "lesson/add",
    lesson: lesson(h.present, { id: "w1", classGroupId: "c1", day: 0, slotId: "s1" }),
  });
  h = scheduleReducer(h, {
    type: "lesson/add",
    lesson: lesson(h.present, { id: "w3", classGroupId: "c1", day: 0, slotId: "s3" }),
  });
  const win = detectClassDayWindows({
    lessons: h.present.lessons,
    classGroupId: "c1",
    day: 0,
    shiftSlots: firstSlots,
  });
  assert.deepEqual(Array.from(win), ["s2"]);

  // Копирование класс → класс и параллель 5 → 6, затем очистка дня
  const afterClassCopy = copyClassToClass({
    state: h.present,
    fromClassId: "c1",
    toClassId: "c2",
    day: 0,
  });
  assert.equal(afterClassCopy.lessons.filter((l) => l.classGroupId === "c2" && l.day === 0).length, 2);

  const { next: afterParallelCopy, copiedPairs } = copyParallelToParallel({
    state: afterClassCopy,
    fromGrade: "5",
    toGrade: "6",
    day: 0,
  });
  assert.equal(copiedPairs, 2);
  assert.equal(afterParallelCopy.lessons.filter((l) => l.classGroupId === "c_6a" && l.day === 0).length, 2);

  const cleared = clearLessonsForDay({ state: afterParallelCopy, day: 0, classIds: ["c_6a", "c_6b"] });
  assert.equal(cleared.lessons.filter((l) => l.classGroupId === "c_6a" && l.day === 0).length, 0);
  assert.equal(cleared.lessons.filter((l) => l.classGroupId === "c1" && l.day === 0).length, 2);
});

step("Этап 5: равномерное разбиение классов по листам A4 без 1-колоночного хвоста (17 → 6+6+5, 13 → 5+4+4)", () => {
  const items17 = Array.from({ length: 17 }, (_, i) => `c_${i + 1}`);
  const chunks17 = chunkColumnsUniformly(items17, 6);
  assert.deepEqual(chunks17.map((c) => c.length), [6, 6, 5]);

  // При maxPerSheet = 8 из 17 классов получается 3 листа [6, 6, 5], а не [8, 8, 1]
  const chunks17Max8 = chunkColumnsUniformly(items17, 8);
  assert.deepEqual(chunks17Max8.map((c) => c.length), [6, 6, 5]);

  // 13 классов при max=6 делятся на [5, 4, 4], а не [6, 6, 1]
  const items13 = Array.from({ length: 13 }, (_, i) => `c_${i + 1}`);
  assert.deepEqual(chunkColumnsUniformly(items13, 6).map((c) => c.length), [5, 4, 4]);

  assert.equal(
    compactTeacherName("Константинопольский Александр Сергеевич", true),
    "Константинопольский А.С.",
  );
});

step("Этап 5: генератор печатных листов поддерживает разрезы по классам / учителям / кабинетам и отсечение пустых хвостов", () => {
  const demo = createDemoState();
  // По классам: обе смены на понедельник -> 2 листа (1 лист для 5 классов 1-й смены + 1 лист для 3 классов 2-й смены)
  const sheetsBoth = buildPrintSheets(demo, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "both",
    viewType: "classes",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  });
  assert.equal(sheetsBoth.length, 2);
  assert.equal(sheetsBoth[0]?.sheetNumber, 1);
  assert.equal(sheetsBoth[0]?.totalSheets, 2);
  // В 1-й смене на Пн последний занятый слот — 6-й (совмещёнка физкультуры), пустой 7-й слот отсечён!
  assert.equal(sheetsBoth[0]?.rows.length, 6, "пустой хвостовой 7-й слот не печатается");

  // Разрезы «По учителям» и «По кабинетам» формируют корректные таблицы с нумерацией
  const teacherSheets = buildPrintSheets(demo, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "first",
    viewType: "teachers",
    density: "compact",
    maxColumnsPerSheet: 6,
    blackAndWhite: true,
    trimTrailingEmptySlots: true,
  });
  assert.ok(teacherSheets.length >= 1 && teacherSheets[0]!.columns.length > 0);
  assert.equal(teacherSheets[0]?.viewTitle, "По учителям");

  const roomSheets = buildPrintSheets(demo, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "first",
    viewType: "classrooms",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  });
  assert.ok(roomSheets.length >= 1 && roomSheets[0]!.columns[0]?.title.startsWith("Каб. "));
});

step("Лист как на фото: состав первой смены (5, 7, 9, 10, 11 параллели, 23 класса) и группировка в блоки", () => {
  const demo = createDemoState();
  const first = demo.classGroups.filter((c) => c.shiftId === "first").sort((a, b) => a.order - b.order);
  assert.deepEqual(
    first.map((c) => c.name),
    [
      "5А", "5Б", "5В", "5Г", "5Д",
      "7А", "7Б", "7В", "7Г",
      "9А", "9Б", "9В", "9Г", "9Д",
      "10Ае/н", "10Агум", "10Б", "10В", "10Г",
      "11А", "11Б", "11В", "11Г",
    ],
  );
  const second = demo.classGroups.filter((c) => c.shiftId === "second");
  assert.deepEqual(second.map((c) => c.name), ["6А", "6Б", "6В", "6Г", "8А", "8Б", "8В", "8Г"]);

  const blocks = groupClassesByGrade(first);
  assert.deepEqual(blocks.map((b) => b.grade), ["5", "7", "9", "10", "11"]);
  assert.deepEqual(blocks.map((b) => b.title), [
    "5-е классы", "7-е классы", "9-е классы", "10-е классы", "11-е классы",
  ]);
  assert.deepEqual(blocks.map((b) => b.classes.length), [5, 4, 5, 5, 4]);
  assert.deepEqual(blocks[3]?.classes.map((c) => c.name), ["10Ае/н", "10Агум", "10Б", "10В", "10Г"]);
  assert.equal(gradeTitle("5"), "5-е классы");
  assert.equal(gradeTitle("11"), "11-е классы");
  assert.equal(gradeTitle(""), "Без параллели");

  // Число уроков как на фото: 5/7/10 — 7 уроков, 9/11 — 6 уроков.
  for (const cg of first) {
    const expected = cg.name.startsWith("9") || cg.name.startsWith("11") ? 6 : 7;
    assert.equal(demo.classDaySlotCounts?.[`${cg.id}|0`], expected, cg.name);
  }
});

step("Лист как на фото: звонки понедельника 8.00-8.40 … 13.10-13.50 и заголовок листа", () => {
  const demo = createDemoState();
  assert.equal(demo.dayTemplates?.["0"], "tpl_monday", "понедельник должен использовать шаблон понедельника");
  const mondaySlots = effectiveSlotsForDay(demo, 0)
    .filter((s) => s.shiftId === "first")
    .sort((a, b) => a.position - b.position);
  assert.deepEqual(
    mondaySlots.map((s) => `${s.start}-${s.end}`),
    ["08:00-08:40", "08:50-09:30", "09:45-10:25", "10:40-11:20", "11:40-12:20", "12:25-13:05", "13:10-13:50"],
  );
  assert.equal(mondaySlots[0]?.label, "Разговоры о важном");

  assert.equal(formatPrintTime("08:00"), "8.00");
  assert.equal(formatPrintTime("13:10"), "13.10");
  assert.equal(formatPrintRange("08:00", "08:40"), "8.00-8.40");
  assert.equal(formatPrintRange("12:25", "13:05"), "12.25-13.05");
  assert.equal(formatRuDayMonth("2026-12-07"), "7 декабря");
  assert.equal(formatRuDayMonth("2026-01-01"), "1 января");
  assert.equal(shiftShortName("Первая смена", "first"), "1 смены");
  assert.equal(shiftShortName("Вторая смена", "second"), "2 смены");
  assert.equal(
    photoTitleForSheet({ shiftName: "Первая смена", shiftId: "first", dayName: "Понедельник", dateIso: "2026-12-07" }),
    "Расписание уроков 1 смены на понедельник, 7 декабря",
  );
});

step("Лист как на фото: вся первая смена — один лист блоками по параллелям (предмет + кабинет, прочерк, классный час в ячейке)", () => {
  const demo = createDemoState();
  const sheets = buildPrintSheets(demo, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "first",
    viewType: "classes",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  });
  assert.equal(sheets.length, 1, "вся первая смена должна помещаться на один лист");
  const sheet = sheets[0]!;
  assert.ok(
    sheet.photoTitle?.startsWith("Расписание уроков 1 смены на понедельник, "),
    `заголовок как на фото, получено: ${sheet.photoTitle}`,
  );
  assert.match(sheet.photoTitle ?? "", / \d+ (января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)$/);
  assert.equal(sheet.shiftShortName, "1 смены");
  assert.ok(sheet.blocks, "лист должен содержать блоки по параллелям");
  assert.deepEqual(sheet.blocks!.map((b) => b.grade), ["5", "7", "9", "10", "11"]);
  assert.deepEqual(sheet.blocks!.map((b) => b.columns.length), [5, 4, 5, 5, 4]);
  // Все 23 класса смены присутствуют на листе.
  assert.equal(sheet.blocks!.reduce((acc, b) => acc + b.columns.length, 0), 23);
  assert.equal(sheet.columns.length, 23);

  // Блок 5-й параллели: 6 строк на понедельник (совмещёнка на 6-м уроке, 7-й пустой отсечён).
  const block5 = sheet.blocks!.find((b) => b.grade === "5")!;
  assert.equal(block5.rows.length, 6);
  assert.equal(block5.rows[0]?.start, "08:00");
  assert.equal(block5.rows[0]?.end, "08:40");
  assert.equal(block5.rows[5]?.start, "12:25");
  assert.equal(block5.rows[5]?.end, "13:05");

  // Ячейка с уроком: короткое название предмета + номер кабинета без «к.», без педагога.
  const lessonCell = block5.rows[1]?.cells["c_5a"];
  assert.ok(lessonCell && !lessonCell.empty, "у 5А на 2-м уроке должен быть урок");
  assert.ok(lessonCell.primaryText.length > 0);
  assert.ok(lessonCell.badgeText && !lessonCell.badgeText.startsWith("к."), "кабинет без префикса «к.»");
  assert.equal(lessonCell.secondaryText, undefined, "педагог на листе как на фото не печатается");

  // Пустая ячейка без подписи слота — прочерк «—» (у 5В нет урока на 6-м уроке понедельника).
  const emptyCell = block5.rows[5]?.cells["c_5v"];
  assert.ok(emptyCell && emptyCell.empty, "пустая ячейка должна быть пустой");
  assert.equal(emptyCell.primaryText, "—");

  // Пустой 1-й урок понедельника — «Разговоры о важном» в ячейке, как на фото.
  // В демо у всех классов есть урок на 1-м слоте, поэтому убираем урок 5В на понедельник, чтобы проверить классный час.
  const withoutFirstLesson = structuredClone(demo);
  withoutFirstLesson.lessons = withoutFirstLesson.lessons.filter(
    (l) => !(l.classGroupId === "c_5v" && l.day === 0 && l.slotId === "s1_1"),
  );
  const sheetsNoFirst = buildPrintSheets(withoutFirstLesson, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "first",
    viewType: "classes",
    density: "normal",
    maxColumnsPerSheet: 6,
    blackAndWhite: false,
    trimTrailingEmptySlots: true,
  });
  const block5NoFirst = sheetsNoFirst[0]!.blocks!.find((b) => b.grade === "5")!;
  const classHourCell = block5NoFirst.rows[0]?.cells["c_5v"];
  assert.ok(classHourCell && !classHourCell.empty, "классный час должен печататься в ячейке");
  assert.equal(classHourCell.primaryText, "Разговоры о важном");
});

step("Лист как на фото: вторая смена — один лист блоками 6 и 8 параллелей", () => {
  const demo = createDemoState();
  const sheets = buildPrintSheets(demo, {
    period: "day",
    day: 0,
    weekOffset: 0,
    shiftFilter: "second",
    viewType: "classes",
    density: "compact",
    maxColumnsPerSheet: 6,
    blackAndWhite: true,
    trimTrailingEmptySlots: true,
  });
  assert.equal(sheets.length, 1);
  assert.deepEqual(sheets[0]?.blocks?.map((b) => b.grade), ["6", "8"]);
  assert.deepEqual(sheets[0]?.blocks?.map((b) => b.columns.length), [4, 4]);
  assert.ok(sheets[0]?.photoTitle?.includes("2 смены"));
});

step("Календарь: доска открывается на сегодня, в выходные — на ближайшем учебном дне", () => {
  const five = [0, 1, 2, 3, 4];
  // Среда 23.12.2026 — учебный день: открываем среду текущей недели.
  assert.deepEqual(initialCalendarPosition(five, new Date(2026, 11, 23)), { day: 2, weekOffset: 0 });
  // Пятница 25.12.2026 — учебный день.
  assert.deepEqual(initialCalendarPosition(five, new Date(2026, 11, 25)), { day: 4, weekOffset: 0 });
  // Суббота 26.12.2026 при пятидневке — понедельник следующей недели.
  assert.deepEqual(initialCalendarPosition(five, new Date(2026, 11, 26)), { day: 0, weekOffset: 1 });
  // Воскресенье 27.12.2026 при пятидневке — тоже понедельник следующей недели.
  assert.deepEqual(initialCalendarPosition(five, new Date(2026, 11, 27)), { day: 0, weekOffset: 1 });
  // Воскресенье при семидневке — воскресенье текущей недели.
  assert.deepEqual(initialCalendarPosition([0, 1, 2, 3, 4, 5, 6], new Date(2026, 11, 27)), {
    day: 6,
    weekOffset: 0,
  });
  // Пустой набор дней не ломает календарь.
  assert.deepEqual(initialCalendarPosition([], new Date(2026, 11, 23)), { day: 0, weekOffset: 0 });
  // Подпись диапазона недели не пустая и меняется со сдвигом недели.
  const current = formatWeekRange(five, 0);
  const next = formatWeekRange(five, 1);
  assert.ok(current.length > 0 && next.length > 0 && current !== next);
});

console.log(`\nВсего проверок пройдено: ${passed}\n`);
