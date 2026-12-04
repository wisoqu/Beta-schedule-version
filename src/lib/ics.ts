import type { ScheduleState } from "../types.ts";

const DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA"] as const;

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Понедельник текущей недели (00:00). */
function mondayOfCurrentWeek(): Date {
  const now = new Date();
  const day = now.getDay(); // 0 — воскресенье
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() + diff);
  return monday;
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}00`
  );
}

/**
 * Календарный файл класса: еженедельная серия уроков.
 * Время плавающее (без часового пояса) — расписание школы живёт в одном
 * часовом поясе, поэтому файл одинаково читается в Google, Яндекс и Apple Календаре.
 */
export function buildClassIcs(state: ScheduleState, classGroupId: string): string {
  const classGroup = state.classGroups.find((c) => c.id === classGroupId);
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((t) => [t.id, t]));
  const classroomById = new Map(state.classrooms.map((c) => [c.id, c]));
  const slotById = new Map(state.slots.map((s) => [s.id, s]));

  const monday = mondayOfCurrentWeek();
  const lessons = state.lessons.filter((lesson) => lesson.classGroupId === classGroupId);
  const days = Math.max(5, Math.min(6, state.schoolDays));

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Beta Schedule//School Timetable//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`Расписание ${classGroup?.name ?? ""}`.trim())}`,
  ];

  for (const lesson of lessons) {
    if (lesson.day >= days) continue;
    const slot = slotById.get(lesson.slotId);
    if (!slot) continue;
    const subject = subjectById.get(lesson.subjectId);
    const teacher = teacherById.get(lesson.teacherId);
    const classroom = classroomById.get(lesson.classroomId);

    const start = new Date(monday);
    start.setDate(monday.getDate() + lesson.day);
    const [sh, sm] = slot.start.split(":").map(Number);
    const [eh, em] = slot.end.split(":").map(Number);
    start.setHours(sh ?? 0, sm ?? 0, 0, 0);
    const end = new Date(start);
    end.setHours(eh ?? 0, em ?? 0, 0, 0);

    const summary = [subject?.name ?? "Урок", teacher?.fullName].filter(Boolean).join(" — ");
    const description = [
      `Класс: ${classGroup?.name ?? ""}`,
      classroom?.name ? `Кабинет: ${classroom.name}` : "",
      lesson.note,
    ]
      .filter(Boolean)
      .join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${lesson.id}@beta-schedule`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${DAY_CODES[lesson.day] ?? "MO"}`,
      ...[...new Set([...(lesson.cancelledDates ?? []), ...Object.keys(lesson.overrides ?? {})])].map(date => `EXDATE:${date.replace(/-/g, "")}T${slot.start.replace(":", "")}00`),
      `SUMMARY:${escapeText(summary)}`,
      `LOCATION:${escapeText(classroom?.name ?? "")}`,
      `DESCRIPTION:${escapeText(description)}`,
      "END:VEVENT",
    );
    for (const [date, override] of Object.entries(lesson.overrides ?? {})) {
      if (lesson.cancelledDates?.includes(date)) continue;
      const dateText = date.replace(/-/g, "");
      const replacedSubject = subjectById.get(override.subjectId ?? lesson.subjectId);
      const replacedTeacher = teacherById.get(override.teacherId ?? lesson.teacherId);
      const replacedRoom = classroomById.get(override.classroomId ?? lesson.classroomId);
      lines.push("BEGIN:VEVENT", `UID:${lesson.id}-${date}@beta-schedule`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
        `DTSTART:${dateText}T${slot.start.replace(":", "")}00`, `DTEND:${dateText}T${slot.end.replace(":", "")}00`,
        `SUMMARY:${escapeText([replacedSubject?.name ?? "Урок", replacedTeacher?.fullName].filter(Boolean).join(" — "))}`,
        `LOCATION:${escapeText(replacedRoom?.name ?? "")}`,
        `DESCRIPTION:${escapeText(`Разовое изменение · Класс: ${classGroup?.name ?? ""}`)}`, "END:VEVENT");
    }
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain"): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
