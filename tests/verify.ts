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

console.log(`\nВсего проверок пройдено: ${passed}\n`);
