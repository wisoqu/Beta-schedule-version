import { lessonOnDate } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React, { useMemo, useState } from "react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import type { ScheduleState } from "../types.ts";

interface ClassWeekModalProps {
  state: ScheduleState;
  weekOffset?: number;
  initialClassId?: string;
  onClose: () => void;
  /** Встроенный режим — без модального окна, для основной области доски. */
  inline?: boolean;
}

/** Неделя одного класса: сколько уроков, где «окна» и кто ведёт. */
export const ClassWeekModal: React.FC<ClassWeekModalProps> = ({
  state,
  weekOffset = 0,
  initialClassId,
  onClose,
  inline = false,
}) => {
  const { t } = useUI();
  const [classGroupId, setClassGroupId] = useState(
    initialClassId ?? state.classGroups[0]?.id ?? "",
  );

  const classGroup = state.classGroups.find((c) => c.id === classGroupId);
  const shiftId = classGroup?.shiftId ?? state.shifts[0]?.id ?? "";
  const slots = useMemo(
    () =>
      state.slots
        .filter((slot) => slot.shiftId === shiftId)
        .sort((a, b) => a.position - b.position),
    [state.slots, shiftId],
  );
  const days = Math.max(5, Math.min(6, state.schoolDays));

  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((x) => [x.id, x]));
  const classroomById = new Map(state.classrooms.map((c) => [c.id, c]));

  const lessons = state.lessons.filter((lesson) => lesson.classGroupId === classGroupId);
  const activeLessons = lessons.filter(l => l.day < days && !l.cancelledDates?.includes(dateForDay(l.day, weekOffset)));
  const totalLessons = activeLessons.length;
  const windows = Array.from({ length: days }, (_, day) => {
    const occupied = slots.map((slot, index) => activeLessons.some(l => l.day === day && l.slotId === slot.id) ? index : -1).filter(index => index >= 0);
    return occupied.length > 1 ? occupied[occupied.length - 1]! - occupied[0]! + 1 - occupied.length : 0;
  }).reduce((sum, count) => sum + count, 0);

  const dayCodes = ["mon", "tue", "wed", "thu", "fri", "sat"];

  const content = (
    <>
      <div className="flex flex-wrap items-center gap-3 pb-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500 dark:text-zinc-400">{t("view.classPick")}</span>
          <select
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            value={classGroupId}
            onChange={(event) => setClassGroupId(event.target.value)}
          >
            {[...state.classGroups].sort((a,b) => a.order-b.order).map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg bg-zinc-100 px-2 py-1 font-medium dark:bg-zinc-800">
            {t("week.lessons")}: {totalLessons}
          </span>
          <span className="rounded-lg bg-zinc-100 px-2 py-1 font-medium dark:bg-zinc-800">
            {t("week.windows")}: {windows}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-xs">
          <thead>
            <tr>
              <th className="w-24 border-b border-zinc-200 px-2 py-1.5 font-medium text-zinc-500 dark:border-zinc-700">
                {t("editor.slot")}
              </th>
              {Array.from({ length: days }).map((_, index) => (
                <th
                  key={index}
                  className="border-b border-zinc-200 px-2 py-1.5 font-semibold dark:border-zinc-700"
                >
                  {t(`day.short.${dayCodes[index] ?? "mon"}` as Parameters<typeof t>[0])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot) => (
              <tr key={slot.id}>
                <td className="border-b border-zinc-100 px-2 py-2 font-mono text-[11px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                  {slot.position} · {slot.start}
                </td>
                {Array.from({ length: days }).map((_, dayIndex) => {
                  const lesson = lessons.find(
                    (l) => l.day === dayIndex && l.slotId === slot.id,
                  );
                  const shown = lesson ? lessonOnDate(lesson, dateForDay(dayIndex, weekOffset)) : undefined;
                  return (
                    <td
                      key={dayIndex}
                      className="border-b border-zinc-100 px-2 py-2 align-top dark:border-zinc-800"
                    >
                      {lesson ? (
                        <div className="flex flex-col gap-0.5">
                          {lesson.cancelledDates?.includes(dateForDay(dayIndex, weekOffset)) && <span className="font-bold text-red-700">Отменено</span>}
                          {lesson.overrides?.[dateForDay(dayIndex, weekOffset)] && <span className="font-semibold text-amber-700">Разовое изменение</span>}
                          <span className="font-semibold">
                            {subjectById.get(shown?.subjectId ?? "")?.name ?? "—"}
                          </span>
                          <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                            {teacherById.get(shown?.teacherId ?? "")?.fullName ?? ""}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-400">
                            {classroomById.get(shown?.classroomId ?? "")?.name ?? ""}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-zinc-300 dark:text-zinc-600">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );

  if (inline) {
    return (
      <div className="h-full overflow-auto p-4">
        <h2 className="mb-2 text-lg font-bold tracking-tight">{t("week.title")}</h2>
        {content}
      </div>
    );
  }

  return (
    <Modal
      title={t("week.title")}
      subtitle={classGroup ? `${classGroup.name} · ${state.shifts.find((s) => s.id === shiftId)?.name ?? ""}` : undefined}
      onClose={onClose}
      width="max-w-5xl"
    >
      {content}
    </Modal>
  );
};
