import { isCancelled, lessonOnDate } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { useMemo, useState } from "react";
import { Check, Clock, Plus, Search, Sparkles, Trash2, Unlink, Users } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { buildContext, detectConflicts } from "../lib/conflicts.ts";
import { planMove, classesOfShift } from "../lib/moves.ts";
import { makeId } from "../lib/ids.ts";
import {
  buildClassroomSuggestions,
  compareNatural,
  getClassroomFloor,
  sortClassroomsNaturally,
} from "../lib/dictionaries.ts";
import type { Lesson, ScheduleState } from "../types.ts";

export interface EditorTarget {
  /** Готовый урок для редактирования. */
  lessonId?: string;
  /** Новая ячейка для создания урока. */
  createAt?: { classGroupId: string; slotId: string; day: number };
}

interface LessonEditorProps {
  state: ScheduleState;
  weekOffset: number;
  target: EditorTarget;
  onClose: () => void;
}

interface Draft {
  classGroupId: string;
  slotId: string;
  day: number;
  subjectId: string;
  teacherId: string;
  classroomId: string;
  note: string;
  mergePartnerClassId: string;
}

const RECENT_SUBJECTS_KEY = "schedule.recent.subjects.v1";

function readRecentSubjects(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SUBJECTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function recordRecentSubject(id: string): void {
  if (!id) return;
  try {
    const current = readRecentSubjects().filter((x) => x !== id);
    current.unshift(id);
    window.localStorage.setItem(RECENT_SUBJECTS_KEY, JSON.stringify(current.slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

export const LessonEditor: React.FC<LessonEditorProps> = ({
  state,
  weekOffset,
  target,
  onClose,
}) => {
  const { t, pushToast } = useUI();
  const { dispatch } = useScheduleStore();

  const existing = target.lessonId
    ? state.lessons.find((l) => l.id === target.lessonId)
    : undefined;

  const initialDraft = useMemo<Draft>(() => {
    if (existing) {
      return {
        classGroupId: existing.classGroupId,
        slotId: existing.slotId,
        day: existing.day,
        subjectId: existing.subjectId,
        teacherId: existing.teacherId,
        classroomId: existing.classroomId,
        note: existing.note,
        mergePartnerClassId: "",
      };
    }
    const create = target.createAt;
    const firstSub = state.subjects[0];
    const defTeacherId = firstSub?.defaultTeacherId ?? "";
    const defTeacher = defTeacherId ? state.teachers.find((x) => x.id === defTeacherId) : undefined;
    const defRoomId = defTeacher?.defaultClassroomId ?? "";

    return {
      classGroupId: create?.classGroupId ?? state.classGroups[0]?.id ?? "",
      slotId: create?.slotId ?? state.slots[0]?.id ?? "",
      day: create?.day ?? 0,
      subjectId: firstSub?.id ?? "",
      teacherId: defTeacherId,
      classroomId: defRoomId,
      note: "",
      mergePartnerClassId: "",
    };
  }, [existing, state.classGroups, state.slots, state.subjects, state.teachers, target.createAt]);

  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [teacherManual, setTeacherManual] = useState(Boolean(existing?.teacherId));
  const [roomManual, setRoomManual] = useState(Boolean(existing?.classroomId));

  // Поиск и ручное добавление предмета (1.2)
  const [subjectQuery, setSubjectQuery] = useState("");
  const [manualSubjectOpen, setManualSubjectOpen] = useState(false);
  const [manualSubjectName, setManualSubjectName] = useState("");
  const [recentSubjectIds] = useState<string[]>(() => readRecentSubjects());

  // Поиск и фильтрация кабинета (1.3)
  const [roomQuery, setRoomQuery] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);

  // Разовые изменения на конкретную дату
  const [cancelDate, setCancelDate] = useState(dateForDay(initialDraft.day, weekOffset));
  const [daySubject, setDaySubject] = useState(
    existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.subjectId ??
      initialDraft.subjectId,
  );
  const [dayTeacher, setDayTeacher] = useState(
    existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.teacherId ??
      initialDraft.teacherId,
  );
  const [dayRoom, setDayRoom] = useState(
    existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.classroomId ??
      initialDraft.classroomId,
  );

  const selectDate = (date: string) => {
    setCancelDate(date);
    setDaySubject(existing?.overrides?.[date]?.subjectId ?? existing?.subjectId ?? "");
    setDayTeacher(existing?.overrides?.[date]?.teacherId ?? existing?.teacherId ?? "");
    setDayRoom(existing?.overrides?.[date]?.classroomId ?? existing?.classroomId ?? "");
  };

  const dateIsValid = () => {
    const d = new Date(`${cancelDate}T12:00:00`);
    if (
      !existing ||
      !cancelDate ||
      Number.isNaN(d.getTime()) ||
      (d.getDay() + 6) % 7 !== existing.day
    ) {
      window.alert("Выберите дату, соответствующую дню урока.");
      return false;
    }
    return true;
  };

  const saveOccurrence = () => {
    if (!existing || !dateIsValid()) return;
    const override: NonNullable<Lesson["overrides"]>[string] = {
      ...existing.overrides?.[cancelDate],
    };
    for (const [field, value] of [
      ["subjectId", daySubject],
      ["teacherId", dayTeacher],
      ["classroomId", dayRoom],
    ] as const) {
      if (value === existing[field]) delete override[field];
      else override[field] = value;
    }
    const overrides = { ...existing.overrides, [cancelDate]: override };
    if (Object.keys(override).length === 0) delete overrides[cancelDate];
    const lessons = state.lessons
      .filter((l) => l.day === existing.day && !isCancelled(l, cancelDate))
      .map((l) => {
        const item =
          l.id === existing.id || l.id === existing.mergedWithId ? { ...l, overrides } : l;
        return lessonOnDate(item, cancelDate);
      });
    const conflicts = detectConflicts(buildContext({ ...state, lessons })).filter(
      (c) =>
        c.lessonIds.includes(existing.id) ||
        Boolean(existing.mergedWithId && c.lessonIds.includes(existing.mergedWithId)),
    );
    if (
      conflicts.length &&
      !window.confirm(
        `В этот день появятся накладки:\n${conflicts.map((c) => c.detail).join("\n")}\n\nСохранить изменение?`,
      )
    )
      return;
    dispatch({ type: "lesson/update", id: existing.id, patch: { overrides } });
    onClose();
  };

  /**
   * Выбор предмета одним кликом:
   * - подставляет учителя по умолчанию (если завуч ещё не выбрал учителя вручную),
   * - если у подставленного учителя закреплён основной кабинет и он свободен — подставляет его.
   */
  const applySubjectPick = (subjectId: string) => {
    const sub = state.subjects.find((s) => s.id === subjectId);
    const fallbackTeacher =
      sub?.defaultTeacherId ||
      state.teachers.find((x) => x.subjects.includes(subjectId))?.id ||
      "";
    const nextTeacherId = teacherManual ? draft.teacherId : fallbackTeacher || draft.teacherId;
    const teacherObj = nextTeacherId
      ? state.teachers.find((x) => x.id === nextTeacherId)
      : undefined;
    const nextRoomId = roomManual
      ? draft.classroomId
      : teacherObj?.defaultClassroomId ?? draft.classroomId;

    setDraft((prev) => ({
      ...prev,
      subjectId,
      teacherId: nextTeacherId,
      classroomId: nextRoomId,
    }));
  };

  const handleTeacherChange = (nextTeacherId: string) => {
    setTeacherManual(true);
    const teacherObj = nextTeacherId
      ? state.teachers.find((x) => x.id === nextTeacherId)
      : undefined;
    setDraft((prev) => ({
      ...prev,
      teacherId: nextTeacherId,
      classroomId:
        !roomManual && teacherObj?.defaultClassroomId
          ? teacherObj.defaultClassroomId
          : prev.classroomId,
    }));
  };

  const handleCreateInlineSubject = () => {
    const name = manualSubjectName.trim() || subjectQuery.trim();
    if (!name) return;
    const found = state.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (found) {
      applySubjectPick(found.id);
      setManualSubjectName("");
      setManualSubjectOpen(false);
      return;
    }
    const id = makeId("subject");
    dispatch({
      type: "subject/add",
      subject: { id, name, shortName: name.slice(0, 6) },
    });
    setDraft((prev) => ({ ...prev, subjectId: id }));
    setManualSubjectName("");
    setSubjectQuery("");
    setManualSubjectOpen(false);
    pushToast(`Предмет «${name}» добавлен в справочник и выбран`, "success");
  };

  const classGroup = state.classGroups.find((c) => c.id === draft.classGroupId);
  const shiftId = classGroup?.shiftId ?? state.shifts[0]?.id ?? "";
  const shiftSlots = useMemo(
    () =>
      state.slots
        .filter((slot) => slot.shiftId === shiftId)
        .sort((a, b) => a.position - b.position),
    [state.slots, shiftId],
  );

  const partner = existing?.mergedWithId
    ? state.lessons.find((l) => l.id === existing.mergedWithId)
    : undefined;

  const mergeCandidates = useMemo(() => {
    if (!classGroup) return [];
    const classes = classesOfShift(state, shiftId);
    const index = classes.findIndex((c) => c.id === classGroup.id);
    if (index < 0) return [];
    return classes.filter((c) => c.id !== classGroup.id).map((c) => c.id);
  }, [state, classGroup, shiftId]);

  const preview = useMemo(() => {
    const lessonId = existing?.id ?? "draft";
    const draftLesson: Lesson = {
      id: lessonId,
      classGroupId: draft.classGroupId,
      slotId: draft.slotId,
      day: draft.day,
      subjectId: draft.subjectId,
      teacherId: draft.teacherId,
      classroomId: draft.classroomId,
      note: draft.note,
      mergedWithId:
        existing?.mergedWithId ?? (draft.mergePartnerClassId ? "draft_partner" : null),
    };
    const partnerDraft: Lesson[] =
      !existing && draft.mergePartnerClassId
        ? [
            {
              ...draftLesson,
              id: "draft_partner",
              classGroupId: draft.mergePartnerClassId,
              mergedWithId: lessonId,
            },
          ]
        : [];
    const baseLessons =
      !existing && draft.mergePartnerClassId
        ? state.lessons.filter(
            (l) =>
              !(
                l.classGroupId === draft.mergePartnerClassId &&
                l.slotId === draft.slotId &&
                l.day === draft.day
              ),
          )
        : state.lessons;
    const lessons = existing
      ? baseLessons.map((l) => (l.id === existing.id ? draftLesson : l))
      : [...baseLessons, draftLesson, ...partnerDraft];
    const ctx = buildContext({ ...state, lessons });
    return detectConflicts(ctx).filter(
      (conflict) =>
        conflict.lessonIds.includes(lessonId) || conflict.lessonIds.includes("draft_partner"),
    );
  }, [draft, existing, state]);

  const shift = state.shifts.find((s) => s.id === shiftId);

  const handleSave = () => {
    if (!draft.classGroupId || !draft.slotId || !draft.subjectId) {
      window.alert(
        "Выберите класс, время и предмет. Если их нет в списке, добавьте их в справочниках или прямо ниже.",
      );
      return;
    }
    recordRecentSubject(draft.subjectId);

    if (!existing) {
      if (
        state.lessons.some(
          (l) =>
            l.classGroupId === draft.classGroupId &&
            l.slotId === draft.slotId &&
            l.day === draft.day,
        )
      ) {
        window.alert(
          "В этой ячейке уже есть урок. Выберите свободное время или отредактируйте существующий урок.",
        );
        return;
      }
      if (draft.mergePartnerClassId) {
        const occupied = state.lessons.find(
          (l) =>
            l.classGroupId === draft.mergePartnerClassId &&
            l.day === draft.day &&
            l.slotId === draft.slotId,
        );
        if (occupied?.mergedWithId) {
          window.alert("В выбранном втором классе уже есть другой совмещённый урок.");
          return;
        }
        if (
          occupied &&
          !window.confirm(
            "Во втором классе уже стоит урок. При объединении в совмещёнку он будет заменён текущим уроком. Продолжить?",
          )
        ) {
          return;
        }
      }
      const lesson: Lesson = {
        id: makeId("lesson"),
        classGroupId: draft.classGroupId,
        slotId: draft.slotId,
        day: draft.day,
        subjectId: draft.subjectId,
        teacherId: draft.teacherId,
        classroomId: draft.classroomId,
        note: draft.note,
        mergedWithId: null,
      };
      dispatch({ type: "lesson/add", lesson });
      if (draft.mergePartnerClassId) {
        dispatch({
          type: "lesson/merge",
          id: lesson.id,
          partnerClassId: draft.mergePartnerClassId,
        });
      }
      onClose();
      return;
    }

    if (
      existing.classGroupId !== draft.classGroupId ||
      existing.slotId !== draft.slotId ||
      existing.day !== draft.day
    ) {
      const plan = planMove(state, existing.id, {
        classGroupId: draft.classGroupId,
        slotId: draft.slotId,
        day: draft.day,
      });
      if (!plan.ok) {
        window.alert("Не удалось перенести урок: проверьте смену и занятость совмещённого урока.");
        return;
      }
      dispatch({ type: "lesson/apply", changes: plan.changes });
    }

    dispatch({
      type: "lesson/update",
      id: existing.id,
      patch: {
        subjectId: draft.subjectId,
        teacherId: draft.teacherId,
        classroomId: draft.classroomId,
        note: draft.note,
      },
    });
    onClose();
  };

  const handleClassChange = (nextClassId: string) => {
    const nextClass = state.classGroups.find((c) => c.id === nextClassId);
    const nextShift = nextClass?.shiftId ?? shiftId;
    const currentSlot = state.slots.find((s) => s.id === draft.slotId);
    const sameShiftSlots = state.slots
      .filter((slot) => slot.shiftId === nextShift)
      .sort((a, b) => a.position - b.position);
    const matching =
      currentSlot && sameShiftSlots.find((slot) => slot.position === currentSlot.position);
    setDraft((prev) => ({
      ...prev,
      classGroupId: nextClassId,
      slotId: matching?.id ?? sameShiftSlots[0]?.id ?? prev.slotId,
      mergePartnerClassId:
        prev.mergePartnerClassId === nextClassId ? "" : prev.mergePartnerClassId,
    }));
  };

  const handleDelete = () => {
    if (!existing) return;
    if (
      !window.confirm(
        existing.mergedWithId
          ? "Удалить совмещённый урок у обоих классов из постоянного расписания на все недели? Для отмены на один день используйте кнопку выше."
          : "Удалить урок из постоянного расписания на все недели? Для отмены на один день используйте кнопку выше.",
      )
    )
      return;
    dispatch({ type: "lesson/remove", id: existing.id });
    onClose();
  };

  const handleMerge = (partnerClassId: string) => {
    if (!existing) return;
    if (partnerClassId === "") {
      dispatch({ type: "lesson/unmerge", id: existing.id });
      return;
    }
    const occupied = state.lessons.find(
      (l) =>
        l.classGroupId === partnerClassId &&
        l.day === existing.day &&
        l.slotId === existing.slotId,
    );
    if (occupied?.mergedWithId) {
      window.alert("В выбранном классе уже есть другой совмещённый урок.");
      return;
    }
    if (
      occupied &&
      !window.confirm(
        "В этом классе уже есть урок. При объединении его предмет, педагог и кабинет будут заменены данными текущего урока. Продолжить?",
      )
    )
      return;
    dispatch({ type: "lesson/merge", id: existing.id, partnerClassId });
  };

  const teacherOptions = useMemo(() => {
    const subject = state.subjects.find((s) => s.id === draft.subjectId);
    if (!subject) return state.teachers;
    return [...state.teachers].sort(
      (a, b) =>
        Number(b.id === subject.defaultTeacherId) - Number(a.id === subject.defaultTeacherId) ||
        Number(b.subjects.includes(subject.id)) - Number(a.subjects.includes(subject.id)) ||
        a.fullName.localeCompare(b.fullName, "ru"),
    );
  }, [draft.subjectId, state.subjects, state.teachers]);

  // Список недавно использованных предметов (включая часто встречающиеся у этого класса)
  const recentSubjects = useMemo(() => {
    const ids = [...recentSubjectIds];
    for (const l of state.lessons) {
      if (l.classGroupId === draft.classGroupId && l.subjectId && !ids.includes(l.subjectId)) {
        ids.push(l.subjectId);
      }
      if (ids.length >= 6) break;
    }
    return ids
      .map((id) => state.subjects.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
  }, [recentSubjectIds, state.lessons, state.subjects, draft.classGroupId]);

  const filteredSubjects = useMemo(() => {
    const q = subjectQuery.trim().toLowerCase();
    if (!q) return state.subjects;
    return state.subjects.filter((s) =>
      `${s.name} ${s.shortName}`.toLowerCase().includes(q),
    );
  }, [state.subjects, subjectQuery]);

  // 1.3 Подсказки кабинетов: свободные сверху, занятые помечены кем заняты, группировка по этажу, естественная сортировка
  const roomSuggestions = useMemo(
    () =>
      buildClassroomSuggestions({
        state,
        day: draft.day,
        slotId: draft.slotId,
        excludeLessonIds: [existing?.id ?? "", existing?.mergedWithId ?? ""].filter(Boolean),
        teacherId: draft.teacherId,
        query: roomQuery,
        onlyFree,
      }),
    [state, draft.day, draft.slotId, draft.teacherId, existing, roomQuery, onlyFree],
  );

  // Группируем свободные по этажу и отдельно занятые по этажу, чтобы сохранить «свободные сверху + по этажам + естественный порядок»
  const groupedRooms = useMemo(() => {
    const freeByFloor = new Map<string, typeof roomSuggestions>();
    const busyByFloor = new Map<string, typeof roomSuggestions>();

    for (const item of roomSuggestions) {
      const target = item.busy ? busyByFloor : freeByFloor;
      const list = target.get(item.floorLabel) ?? [];
      list.push(item);
      target.set(item.floorLabel, list);
    }

    const sortFloors = (entries: Array<[string, typeof roomSuggestions]>) =>
      entries.sort((a, b) => compareNatural(a[0], b[0]));

    return {
      freeGroups: sortFloors(Array.from(freeByFloor.entries())),
      busyGroups: sortFloors(Array.from(busyByFloor.entries())),
    };
  }, [roomSuggestions]);

  const sortedClassroomsForSelect = useMemo(
    () => sortClassroomsNaturally(state.classrooms),
    [state.classrooms],
  );

  return (
    <Modal
      title={existing ? t("editor.title") : t("editor.new")}
      subtitle={
        classGroup
          ? `${classGroup.name} · ${shift?.name ?? ""} · ${
              state.slots.find((s) => s.id === draft.slotId)?.start ?? ""
            }`
          : undefined
      }
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          {existing ? (
            <button
              type="button"
              onClick={handleDelete}
              className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 size={15} />
              {t("editor.delete")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {t("action.cancel")}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {t("action.save")}
          </button>
        </>
      }
    >
      {existing ? (
        <section className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-zinc-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-zinc-100">
          <p className="font-semibold">Изменение на конкретный день</p>
          <p className="mb-2 text-xs text-zinc-700 dark:text-zinc-300">
            Постоянное расписание при этом не меняется.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium">
              Дата урока{" "}
              <input
                type="date"
                className="ml-1 rounded border border-zinc-300 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                value={cancelDate}
                onChange={(e) => selectDate(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-amber-100 dark:bg-zinc-900 dark:text-zinc-100"
              onClick={() => {
                if (!dateIsValid()) return;
                const dates = existing.cancelledDates ?? [];
                dispatch({
                  type: "lesson/update",
                  id: existing.id,
                  patch: {
                    cancelledDates: dates.includes(cancelDate)
                      ? dates.filter((x) => x !== cancelDate)
                      : [...dates, cancelDate],
                  },
                });
                onClose();
              }}
            >
              {existing.cancelledDates?.includes(cancelDate)
                ? "Восстановить урок"
                : "Отменить урок на эту дату"}
            </button>
          </div>
          <details className="mt-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-sky-800 dark:text-sky-300">
              Заменить педагога, предмет или кабинет на эту дату
            </summary>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-medium">
                Предмет
                <select
                  className={`${inputClass} mt-1`}
                  value={daySubject}
                  onChange={(e) => setDaySubject(e.target.value)}
                >
                  {state.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium">
                Педагог
                <select
                  className={`${inputClass} mt-1`}
                  value={dayTeacher}
                  onChange={(e) => setDayTeacher(e.target.value)}
                >
                  <option value="">Не назначен</option>
                  {state.teachers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium">
                Кабинет
                <select
                  className={`${inputClass} mt-1`}
                  value={dayRoom}
                  onChange={(e) => setDayRoom(e.target.value)}
                >
                  <option value="">Не назначен</option>
                  {sortedClassroomsForSelect.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              className="mt-2.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
              onClick={saveOccurrence}
            >
              Сохранить разовую замену
            </button>
            {existing.overrides?.[cancelDate] ? (
              <button
                type="button"
                className="ml-2 mt-2.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                onClick={() => {
                  const overrides = { ...existing.overrides };
                  delete overrides[cancelDate];
                  dispatch({ type: "lesson/update", id: existing.id, patch: { overrides } });
                  onClose();
                }}
              >
                Убрать замену
              </button>
            ) : null}
          </details>
        </section>
      ) : null}

      <div className="flex flex-col gap-3.5">
        {/* ==================== 1.2 ПАНЕЛЬ ЧИПОВ ПРЕДМЕТОВ ==================== */}
        <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
              {t("editor.subject")} — выбор одним кликом
            </span>
            <button
              type="button"
              onClick={() => setManualSubjectOpen((v) => !v)}
              className="text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-400"
            >
              {manualSubjectOpen ? "Скрыть ручной ввод" : "+ Свой предмет вручную"}
            </button>
          </div>

          <div className="relative mb-2">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-2 text-zinc-400"
            />
            <input
              type="text"
              aria-label="Поиск предмета"
              placeholder="Быстрый фильтр предмета…"
              value={subjectQuery}
              onChange={(e) => setSubjectQuery(e.target.value)}
              className={`${inputClass} pl-8`}
            />
          </div>

          {!subjectQuery.trim() && recentSubjects.length > 0 ? (
            <div className="mb-2">
              <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                <Clock size={10} /> Недавно использованные
              </p>
              <div className="flex flex-wrap gap-1">
                {recentSubjects.map((sub) => {
                  const active = draft.subjectId === sub.id;
                  return (
                    <button
                      key={`recent_${sub.id}`}
                      type="button"
                      onClick={() => applySubjectPick(sub.id)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-sky-600 bg-sky-700 text-white shadow-xs"
                          : "border-sky-200 bg-sky-50/80 text-sky-900 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
                      }`}
                    >
                      {active ? <Check size={12} /> : null}
                      {sub.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex max-h-36 flex-wrap gap-1 overflow-y-auto pt-0.5">
            {filteredSubjects.map((sub) => {
              const active = draft.subjectId === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => applySubjectPick(sub.id)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-zinc-900 bg-zinc-900 text-white shadow-xs dark:border-white dark:bg-white dark:text-zinc-900"
                      : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  }`}
                >
                  {active ? <Check size={12} /> : null}
                  {sub.name}
                </button>
              );
            })}
            {filteredSubjects.length === 0 ? (
              <div className="flex items-center gap-2 py-1 text-xs text-zinc-500">
                <span>Ничего не найдено по запросу «{subjectQuery}».</span>
                <button
                  type="button"
                  onClick={handleCreateInlineSubject}
                  className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2.5 py-1 font-semibold text-white"
                >
                  <Plus size={12} /> Добавить «{subjectQuery.trim()}»
                </button>
              </div>
            ) : null}
          </div>

          {manualSubjectOpen ? (
            <div className="mt-2.5 flex items-center gap-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-700">
              <input
                className={inputClass}
                placeholder="Название нового предмета (запасной ручной ввод)"
                value={manualSubjectName}
                onChange={(e) => setManualSubjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleCreateInlineSubject();
                  }
                }}
              />
              <button
                type="button"
                onClick={handleCreateInlineSubject}
                className="shrink-0 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-800"
              >
                Добавить и выбрать
              </button>
            </div>
          ) : null}

          {/* Стандартный select сохранён синхронным для доступности с клавиатуры и существующих тестов */}
          <label className="mt-2 block">
            <span className="sr-only">{t("editor.subject")}</span>
            <select
              aria-label={t("editor.subject")}
              className={inputClass}
              value={draft.subjectId}
              onChange={(event) => applySubjectPick(event.target.value)}
            >
              {state.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        {/* Педагог + Класс + Время */}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.teacher")}
            </span>
            <select
              className={inputClass}
              value={draft.teacherId}
              onChange={(event) => handleTeacherChange(event.target.value)}
            >
              <option value="">{t("common.optional")}</option>
              {teacherOptions.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.fullName}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.class")}
            </span>
            <select
              className={inputClass}
              value={draft.classGroupId}
              onChange={(event) => handleClassChange(event.target.value)}
            >
              {state.classGroups
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.slot")}
            </span>
            <select
              className={inputClass}
              value={draft.slotId}
              onChange={(event) => setDraft((prev) => ({ ...prev, slotId: event.target.value }))}
            >
              {shiftSlots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.position} · {slot.start}–{slot.end}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* ==================== 1.3 ВЫБОР КАБИНЕТА ==================== */}
        <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
              {t("editor.classroom")} — свободные сверху, группировка по этажам
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={onlyFree}
                onChange={(e) => setOnlyFree(e.target.checked)}
              />
              Только свободные
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-2 text-zinc-400"
              />
              <input
                type="text"
                aria-label="Поиск кабинета"
                placeholder="Поиск по номеру, этажу или назначению (209А, физика)…"
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
                className={`${inputClass} pl-8`}
              />
            </div>

            <label className="block">
              <span className="sr-only">{t("editor.classroom")}</span>
              <select
                aria-label={t("editor.classroom")}
                className={inputClass}
                value={draft.classroomId}
                onChange={(event) => {
                  setRoomManual(true);
                  setDraft((prev) => ({ ...prev, classroomId: event.target.value }));
                }}
              >
                <option value="">{t("common.optional")}</option>
                {roomSuggestions.map(({ classroom: room, busy, occupiedBy }) => {
                  const floor = getClassroomFloor(room);
                  return (
                    <option key={room.id} value={room.id}>
                      {room.name}
                      {floor ? ` · ${floor} этаж` : ""}
                      {room.role ? ` · ${room.role}` : ""}
                      {busy ? ` (занят: ${occupiedBy.join("; ")})` : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>

          {/* Наглядная панель кабинетов по этажам */}
          <div className="mt-2.5 max-h-40 space-y-2 overflow-y-auto pr-1">
            {groupedRooms.freeGroups.map(([floorLabel, items]) => (
              <div key={`free_${floorLabel}`}>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  {floorLabel} — свободны ({items.length})
                </p>
                <div className="flex flex-wrap gap-1">
                  {items.map(({ classroom: room, isTeacherDefault }) => {
                    const selected = draft.classroomId === room.id;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => {
                          setRoomManual(true);
                          setDraft((prev) => ({ ...prev, classroomId: room.id }));
                        }}
                        title={
                          [
                            `Каб. ${room.name}`,
                            room.role,
                            isTeacherDefault ? "Основной кабинет выбранного учителя" : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold transition ${
                          selected
                            ? "border-sky-600 bg-sky-700 text-white"
                            : isTeacherDefault
                              ? "border-emerald-500 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-200"
                              : "border-zinc-200 bg-white text-zinc-800 hover:border-sky-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        }`}
                      >
                        {isTeacherDefault ? <Sparkles size={10} /> : null}
                        {room.name}
                        {room.role ? (
                          <span className="font-sans text-[10px] font-normal opacity-80">
                            · {room.role}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {!onlyFree && groupedRooms.busyGroups.length > 0 ? (
              <div className="border-t border-zinc-200 pt-2 dark:border-zinc-700">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Заняты в этот слот
                </p>
                <div className="flex flex-wrap gap-1">
                  {groupedRooms.busyGroups
                    .flatMap(([, items]) => items)
                    .map(({ classroom: room, occupiedBy }) => {
                      const selected = draft.classroomId === room.id;
                      const who = occupiedBy.join("; ");
                      return (
                        <button
                          key={room.id}
                          type="button"
                          onClick={() => {
                            setRoomManual(true);
                            setDraft((prev) => ({ ...prev, classroomId: room.id }));
                          }}
                          title={`Занят: ${who}`}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition ${
                            selected
                              ? "border-red-600 bg-red-600 text-white"
                              : "border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                          }`}
                        >
                          <span className="font-mono font-bold">{room.name}</span>
                          <span className="max-w-[180px] truncate text-[10px] opacity-85">
                            — {who}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {t("editor.note")}
          </span>
          <input
            className={inputClass}
            value={draft.note}
            placeholder={t("editor.notePlaceholder")}
            onChange={(event) => setDraft((prev) => ({ ...prev, note: event.target.value }))}
          />
        </label>

        {existing ? (
          <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Users size={13} />
              {t("editor.mergeWith")}
            </span>
            {partner ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
                  {t("editor.mergedWith")}{" "}
                  {state.classGroups.find((c) => c.id === partner.classGroupId)?.name ?? ""}
                </span>
                <button
                  type="button"
                  onClick={() => handleMerge("")}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <Unlink size={12} />
                  {t("editor.unmerge")}
                </button>
              </div>
            ) : (
              <select
                className={inputClass}
                value=""
                onChange={(event) => handleMerge(event.target.value)}
              >
                <option value="">{t("editor.mergeNone")}</option>
                {mergeCandidates.map((id) => (
                  <option key={id} value={id}>
                    {state.classGroups.find((c) => c.id === id)?.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : mergeCandidates.length > 0 ? (
          <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Users size={13} />
              Совмещённый урок со вторым классом («совмещёнка»)
            </span>
            <select
              className={inputClass}
              value={draft.mergePartnerClassId}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, mergePartnerClassId: event.target.value }))
              }
            >
              <option value="">{t("editor.mergeNone")}</option>
              {mergeCandidates.map((id) => (
                <option key={id} value={id}>
                  {state.classGroups.find((c) => c.id === id)?.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {preview.length > 0 ? (
          <div className="rounded-xl border border-red-200 bg-red-50/80 px-3 py-2.5 dark:border-red-900/60 dark:bg-red-950/40">
            <p className="text-xs font-semibold text-red-800 dark:text-red-200">
              {t("editor.warning")}
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {preview.map((conflict) => (
                <li key={conflict.key} className="text-[11px] text-red-700 dark:text-red-300">
                  {conflict.detail}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};
