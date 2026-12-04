import { lessonOnDate } from "../lib/occurrence.ts";
import { dateForDay } from "../lib/dates.ts";
import { effectiveSlotsForDay } from "../lib/templates.ts";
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

const DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

function formatRuDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

/** Печатная версия доски: чистая официальная таблица А4 «классы × уроки» на один день. */
export const PrintBoard: React.FC<PrintBoardProps> = ({ state, day, weekOffset, shiftId }) => {
  const { t } = useUI();
  const classes = classesOfShift(state, shiftId);
  const slots = effectiveSlotsForDay(state, day)
    .filter((slot) => slot.shiftId === shiftId)
    .sort((a, b) => a.position - b.position);
  const shift = state.shifts.find((s) => s.id === shiftId);
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((x) => [x.id, x]));
  const classroomById = new Map(state.classrooms.map((c) => [c.id, c]));
  const dateIso = dateForDay(day, weekOffset);

  return (
    <div className="print-page font-sans text-black">
      <div className="mb-2 flex items-end justify-between border-b-2 border-black pb-1.5">
        <div>
          <h1 className="text-base font-extrabold uppercase tracking-tight">
            {state.meta.schoolName} — {t("board.printTitle")}
          </h1>
          <p className="text-[11px] text-zinc-700">
            {DAY_NAMES[day] ?? ""} ({formatRuDate(dateIso)}) · {shift?.name ?? ""} · Учебный год{" "}
            {state.meta.academicYear}
            {state.meta.description ? ` · ${state.meta.description}` : ""}
          </p>
        </div>
        <div className="text-right text-[10px] text-zinc-600">
          Сформировано: {new Date().toLocaleDateString("ru-RU")}
        </div>
      </div>

      {classes.length === 0 ? (
        <p className="py-4 text-xs">В выбранной смене нет классов для печати.</p>
      ) : (
        <table className="w-full border-collapse border border-black text-[10px] leading-snug">
          <thead>
            <tr className="bg-zinc-100">
              <th className="w-8 border border-black px-1 py-1 text-center font-bold">№</th>
              <th className="w-20 border border-black px-1 py-1 text-center font-bold">Звонки</th>
              {classes.map((classGroup) => (
                <th key={classGroup.id} className="border border-black px-1.5 py-1 text-center font-extrabold">
                  {classGroup.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot) => (
              <tr key={slot.id} className="break-inside-avoid">
                <td className="border border-black px-1 py-1 text-center font-bold">
                  {slot.position}
                </td>
                <td className="border border-black px-1 py-1 text-center font-mono text-[9.5px]">
                  {slot.start}–{slot.end}
                  {slot.label ? <div className="font-sans text-[8.5px]">{slot.label}</div> : null}
                </td>
                {classes.map((classGroup) => {
                  const lesson = state.lessons.find(
                    (l) =>
                      l.day === day &&
                      l.slotId === slot.id &&
                      l.classGroupId === classGroup.id,
                  );
                  const shown = lesson ? lessonOnDate(lesson, dateIso) : undefined;
                  const cancelled = lesson?.cancelledDates?.includes(dateIso);
                  const overridden = Boolean(lesson?.overrides?.[dateIso]);
                  const roomName = classroomById.get(shown?.classroomId ?? "")?.name ?? "";
                  const teacherName = teacherById.get(shown?.teacherId ?? "")?.fullName ?? "";
                  const subjectName = subjectById.get(shown?.subjectId ?? "")?.name ?? "";

                  return (
                    <td key={classGroup.id} className="border border-black px-1.5 py-1 align-top">
                      {lesson ? (
                        cancelled ? (
                          <div className="text-[9.5px] font-bold uppercase text-zinc-500 line-through">
                            {subjectName} — ОТМЕНЕНО
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-baseline justify-between gap-1">
                              <span className="font-bold">{subjectName}</span>
                              {roomName ? (
                                <span className="shrink-0 rounded border border-black/40 px-1 font-mono text-[9px] font-bold">
                                  к.{roomName}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[9.5px] text-zinc-800">{teacherName}</div>
                            {overridden ? (
                              <div className="text-[8.5px] font-bold uppercase">Замена на дату</div>
                            ) : null}
                            {shown?.note ? (
                              <div className="text-[8.5px] italic text-zinc-600">{shown.note}</div>
                            ) : null}
                          </div>
                        )
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="mt-3 flex items-center justify-between text-[10px] text-zinc-700">
        <span>Заместитель директора по УВР: ____________________ / ________________ /</span>
        <span>Утверждаю: Директор ____________________</span>
      </div>
    </div>
  );
};
