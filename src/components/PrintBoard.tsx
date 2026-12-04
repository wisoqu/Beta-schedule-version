import { lessonOnDate } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import React from "react";
import type { ScheduleState } from "../types.ts";
import { useUI } from "../store/ui.tsx";
import { classesOfShift } from "../lib/moves.ts";

interface PrintBoardProps {
  state: ScheduleState;
  day: number;
  weekOffset: number;
  shiftId: string;
}

const DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];

/** Печатная версия доски: таблица «классы × уроки» на один день. */
export const PrintBoard: React.FC<PrintBoardProps> = ({ state, day, weekOffset, shiftId }) => {
  const { t } = useUI();
  const classes = classesOfShift(state, shiftId);
  const slots = state.slots
    .filter((slot) => slot.shiftId === shiftId)
    .sort((a, b) => a.position - b.position);
  const shift = state.shifts.find((s) => s.id === shiftId);
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((t) => [t.id, t]));
  const classroomById = new Map(state.classrooms.map((c) => [c.id, c]));

  return (
    <div className="print-page">
      <h1 className="mb-1 text-lg font-bold">
        {state.meta.schoolName} — {t("board.printTitle")}
      </h1>
      <p className="mb-2 text-xs">
        {DAY_NAMES[day] ?? ""} · {dateForDay(day, weekOffset)} · {shift?.name ?? ""} · {state.meta.academicYear}
      </p>
      <table className="w-full border-collapse text-[10px]">
        <thead>
          <tr>
            <th className="w-10 border border-zinc-400 px-1 py-1">№</th>
            <th className="w-16 border border-zinc-400 px-1 py-1">Время</th>
            {classes.map((classGroup) => (
              <th key={classGroup.id} className="border border-zinc-400 px-1 py-1">
                {classGroup.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot.id}>
              <td className="border border-zinc-400 px-1 py-1 text-center font-semibold">
                {slot.position}
              </td>
              <td className="border border-zinc-400 px-1 py-1 text-center">
                {slot.start}
                <br />
                {slot.end}
              </td>
              {classes.map((classGroup) => {
                const lesson = state.lessons.find(
                  (l) =>
                    l.day === day &&
                    l.slotId === slot.id &&
                    l.classGroupId === classGroup.id,
                );
                const shown = lesson ? lessonOnDate(lesson, dateForDay(day, weekOffset)) : undefined;
                return (
                  <td key={classGroup.id} className="border border-zinc-400 px-1 py-1 align-top">
                    {lesson ? (
                      <>
                        {lesson.cancelledDates?.includes(dateForDay(day, weekOffset)) && <div className="font-bold">ОТМЕНЕНО</div>}
                        {lesson.overrides?.[dateForDay(day, weekOffset)] && <div>Разовое изменение</div>}
                        <div className="font-semibold">
                          {subjectById.get(shown?.subjectId ?? "")?.name ?? ""}
                        </div>
                        <div>{teacherById.get(shown?.teacherId ?? "")?.fullName ?? ""}</div>
                        <div className="font-mono">
                          {classroomById.get(shown?.classroomId ?? "")?.name ?? ""}
                        </div>
                      </>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
