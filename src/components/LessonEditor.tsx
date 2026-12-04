import { isCancelled, lessonOnDate } from "../lib/occurrence.ts";
import { parseTime, rangesOverlap } from "../lib/time.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { useMemo, useState } from "react";
import { Trash2, Users, Unlink } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { buildContext, detectConflicts } from "../lib/conflicts.ts";
import { planMove, classesOfShift } from "../lib/moves.ts";
import { makeId } from "../lib/ids.ts";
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

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900";

export const LessonEditor: React.FC<LessonEditorProps> = ({ state, weekOffset, target, onClose }) => {
  const { t } = useUI();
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
    return {
      classGroupId: create?.classGroupId ?? state.classGroups[0]?.id ?? "",
      slotId: create?.slotId ?? state.slots[0]?.id ?? "",
      day: create?.day ?? 0,
      subjectId: state.subjects[0]?.id ?? "",
      teacherId: "",
      classroomId: "",
      note: "",
      mergePartnerClassId: "",
    };
  }, [existing, state.classGroups, state.slots, state.subjects, target.createAt]);

  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [roomFloor, setRoomFloor] = useState("");
  const [roomRole, setRoomRole] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [cancelDate, setCancelDate] = useState(dateForDay(initialDraft.day, weekOffset));
  const [daySubject, setDaySubject] = useState(existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.subjectId ?? initialDraft.subjectId);
  const [dayTeacher, setDayTeacher] = useState(existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.teacherId ?? initialDraft.teacherId);
  const [dayRoom, setDayRoom] = useState(existing?.overrides?.[dateForDay(initialDraft.day, weekOffset)]?.classroomId ?? initialDraft.classroomId);
  const selectDate = (date: string) => {
    setCancelDate(date);
    setDaySubject(existing?.overrides?.[date]?.subjectId ?? existing?.subjectId ?? "");
    setDayTeacher(existing?.overrides?.[date]?.teacherId ?? existing?.teacherId ?? "");
    setDayRoom(existing?.overrides?.[date]?.classroomId ?? existing?.classroomId ?? "");
  };
  const dateIsValid = () => {
    const d = new Date(`${cancelDate}T12:00:00`);
    if (!existing || !cancelDate || Number.isNaN(d.getTime()) || (d.getDay()+6)%7 !== existing.day) { window.alert("Выберите дату, соответствующую дню урока."); return false; }
    return true;
  };
  const saveOccurrence = () => {
    if (!existing || !dateIsValid()) return;
    const override: NonNullable<Lesson["overrides"]>[string] = { ...existing.overrides?.[cancelDate] };
    for (const [field, value] of [["subjectId", daySubject], ["teacherId", dayTeacher], ["classroomId", dayRoom]] as const) {
      if (value === existing[field]) delete override[field];
      else override[field] = value;
    }
    const overrides = { ...existing.overrides, [cancelDate]: override };
    if (Object.keys(override).length === 0) delete overrides[cancelDate];
    const lessons = state.lessons.filter(l => l.day === existing.day && !isCancelled(l, cancelDate)).map(l => {
      const item = l.id === existing.id || l.id === existing.mergedWithId ? { ...l, overrides } : l;
      return lessonOnDate(item, cancelDate);
    });
    const conflicts = detectConflicts(buildContext({ ...state, lessons })).filter(c => c.lessonIds.includes(existing.id) || Boolean(existing.mergedWithId && c.lessonIds.includes(existing.mergedWithId)));
    if (conflicts.length && !window.confirm(`В этот день появятся накладки:\n${conflicts.map(c => c.detail).join("\n")}\n\nСохранить изменение?`)) return;
    dispatch({ type: "lesson/update", id: existing.id, patch: { overrides } }); onClose();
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

  /** Соседние классы той же смены — с ними можно объединить урок. */
  const mergeCandidates = useMemo(() => {
    if (!classGroup) return [];
    const classes = classesOfShift(state, shiftId);
    const index = classes.findIndex((c) => c.id === classGroup.id);
    if (index < 0) return [];
    return classes.filter(c => c.id !== classGroup.id).map(c => c.id);
  }, [state, classGroup, shiftId]);

  /** Предпросмотр накладок для черновика — предупреждаем до сохранения. */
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
      mergedWithId: existing?.mergedWithId ?? (draft.mergePartnerClassId ? "draft_partner" : null),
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
      window.alert("Выберите класс, время и предмет. Если их нет в списке, добавьте их в справочниках или настройках доски.");
      return;
    }
    if (!existing) {
      if (state.lessons.some(l => l.classGroupId === draft.classGroupId && l.slotId === draft.slotId && l.day === draft.day)) {
        window.alert("В этой ячейке уже есть урок. Выберите свободное время или отредактируйте существующий урок.");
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

    // Перенос в другую ячейку (смена класса или времени) — через план переноса.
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
    if (!window.confirm(existing.mergedWithId ? "Удалить совмещённый урок у обоих классов из постоянного расписания на все недели? Для отмены на один день используйте кнопку выше." : "Удалить урок из постоянного расписания на все недели? Для отмены на один день используйте кнопку выше.")) return;
    dispatch({ type: "lesson/remove", id: existing.id });
    onClose();
  };

  const handleMerge = (partnerClassId: string) => {
    if (!existing) return;
    if (partnerClassId === "") {
      dispatch({ type: "lesson/unmerge", id: existing.id });
      return;
    }
    const occupied = state.lessons.find(l => l.classGroupId === partnerClassId && l.day === existing.day && l.slotId === existing.slotId);
    if (occupied?.mergedWithId) { window.alert("В выбранном классе уже есть другой совмещённый урок."); return; }
    if (occupied && !window.confirm("В этом классе уже есть урок. При объединении его предмет, педагог и кабинет будут заменены данными текущего урока. Продолжить?")) return;
    dispatch({ type: "lesson/merge", id: existing.id, partnerClassId });
  };

  const teacherOptions = useMemo(() => {
    const subject = state.subjects.find((s) => s.id === draft.subjectId);
    if (!subject) return state.teachers;
    return [...state.teachers].sort((a, b) => Number(b.subjects.includes(subject.id)) - Number(a.subjects.includes(subject.id)) || a.fullName.localeCompare(b.fullName, "ru"));
  }, [draft.subjectId, state.subjects, state.teachers]);

  return (
    <Modal
      title={existing ? t("editor.title") : t("editor.new")}
      subtitle={
        classGroup
          ? `${classGroup.name} · ${shift?.name ?? ""} · ${state.slots.find((s) => s.id === draft.slotId)?.start ?? ""}`
          : undefined
      }
      onClose={onClose}
      width="max-w-lg"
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
      {existing && <section className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-zinc-900">
        <p className="font-semibold">Изменение на конкретный день</p>
        <p className="mb-2 text-zinc-700">Постоянное расписание при этом не меняется.</p>
        <div className="flex flex-wrap items-center gap-2"><label>Дата урока <input type="date" className="rounded border bg-white p-2" value={cancelDate} onChange={e => selectDate(e.target.value)} /></label>
          <button type="button" className="rounded border border-amber-400 bg-white px-3 py-2 font-medium" onClick={() => { if (!dateIsValid()) return; const dates=existing.cancelledDates ?? []; dispatch({type:"lesson/update", id:existing.id, patch:{cancelledDates: dates.includes(cancelDate) ? dates.filter(x=>x!==cancelDate) : [...dates,cancelDate]}}); onClose(); }}>{existing.cancelledDates?.includes(cancelDate) ? "Восстановить урок" : "Отменить урок на эту дату"}</button>
        </div>
        <details className="mt-3"><summary className="cursor-pointer font-semibold text-sky-800">Заменить педагога, предмет или кабинет на эту дату</summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label>Предмет<select className={inputClass} value={daySubject} onChange={e=>setDaySubject(e.target.value)}>{state.subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>Педагог<select className={inputClass} value={dayTeacher} onChange={e=>setDayTeacher(e.target.value)}><option value="">Не назначен</option>{state.teachers.map(x=><option key={x.id} value={x.id}>{x.fullName}</option>)}</select></label>
            <label>Кабинет<select className={inputClass} value={dayRoom} onChange={e=>setDayRoom(e.target.value)}><option value="">Не назначен</option>{state.classrooms.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          </div><button type="button" className="mt-3 rounded bg-sky-700 px-3 py-2 font-semibold text-white" onClick={saveOccurrence}>Сохранить разовую замену</button>
          {existing.overrides?.[cancelDate] && <button type="button" className="ml-2 mt-3 rounded border bg-white px-3 py-2" onClick={()=>{const overrides={...existing.overrides};delete overrides[cancelDate];dispatch({type:"lesson/update",id:existing.id,patch:{overrides}});onClose();}}>Убрать замену</button>}
        </details>
      </section>}
      <div className="flex flex-col gap-3">
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">Поля ниже задают постоянный урок каждую неделю. Для замены или отмены на один день используйте блок выше.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.subject")}
            </span>
            <select
              className={inputClass}
              value={draft.subjectId}
              onChange={(event) => setDraft((prev) => ({ ...prev, subjectId: event.target.value }))}
            >
              {state.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.teacher")}
            </span>
            <select
              className={inputClass}
              value={draft.teacherId}
              onChange={(event) => setDraft((prev) => ({ ...prev, teacherId: event.target.value }))}
            >
              <option value="">{t("common.optional")}</option>
              {teacherOptions.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.fullName}
                </option>
              ))}
            </select>
          </label>

          <div className="col-span-2 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-800"><p className="mb-2 text-sm font-semibold">Найти кабинет</p><div className="flex flex-wrap gap-2"><input aria-label="Этаж" className={`${inputClass} max-w-32`} placeholder="Этаж" value={roomFloor} onChange={e => setRoomFloor(e.target.value)} /><input aria-label="Назначение кабинета" className={`${inputClass} max-w-52`} placeholder="Предмет или назначение" value={roomRole} onChange={e => setRoomRole(e.target.value)} /><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyFree} onChange={e=>setOnlyFree(e.target.checked)} /> Только свободные</label></div><p className="mt-1 text-xs text-zinc-500">Занятость для выбранного дня и времени; отмены на конкретные даты не учитываются.</p></div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {t("editor.classroom")}
            </span>
            <select
              className={inputClass}
              value={draft.classroomId}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, classroomId: event.target.value }))
              }
            >
              <option value="">{t("common.optional")}</option>
              {state.classrooms.filter(room => {
                if (room.id === draft.classroomId) return true;
                if (roomFloor && room.floor !== roomFloor.trim()) return false;
                if (roomRole && !(`${room.role ?? ""} ${room.name}`.toLowerCase().includes(roomRole.toLowerCase().trim()))) return false;
                const slot = state.slots.find(s => s.id === draft.slotId);
                const busy = slot && state.lessons.some(l => {
                  const other = state.slots.find(s => s.id === l.slotId);
                  return l.id !== existing?.id && l.id !== existing?.mergedWithId && l.day === draft.day && l.classroomId === room.id && other && rangesOverlap({start:parseTime(slot.start),end:parseTime(slot.end)}, {start:parseTime(other.start),end:parseTime(other.end)});
                });
                return !onlyFree || !busy;
              }).map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}{room.floor ? ` · ${room.floor} этаж` : ""}{room.role ? ` · ${room.role}` : ""}
                  {room.capacity ? ` · ${room.capacity} ${t("dict.capacity").toLowerCase()}` : ""}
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
