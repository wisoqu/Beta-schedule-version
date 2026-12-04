const DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

function escapeText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Понедельник начала учебного года (или ближайший понедельник назад от осени),
 * чтобы подписка ICS покрывала весь учебный год, а не только с текущей недели.
 */
function referenceMonday(academicYear) {
  const match = /^(\d{4})/.exec(String(academicYear || ""));
  const year = match ? Number(match[1]) : new Date().getFullYear();
  // 1 сентября начала учебного года (или текущего года)
  const sep1 = new Date(Date.UTC(year, 8, 1, 0, 0, 0));
  const now = new Date();
  // Если 1 сентября в будущем более чем на 60 дней, отступаем на год назад
  const base = sep1.getTime() - now.getTime() > 60 * 86400000
    ? new Date(Date.UTC(year - 1, 8, 1, 0, 0, 0))
    : sep1;
  const day = base.getUTCDay(); // 0 = Sun
  const diff = day === 0 ? -6 : 1 - day;
  base.setUTCDate(base.getUTCDate() + diff);
  return base;
}

function formatLocalDateTime(year, month, day, hhmm) {
  const pad = (v) => String(v).padStart(2, "0");
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return `${year}${pad(month)}${pad(day)}T${pad(h || 0)}${pad(m || 0)}00`;
}

/**
 * Формирует iCalendar (.ics) для выбранного класса.
 * Поддерживает TZID (например, Europe/Moscow), разовые отмены (EXDATE) и разовые замены.
 * Совместимо с Google/Yandex/Apple Calendar и с Interactive Calendar (soqu.duckdns.org).
 */
export function buildClassIcs(state, classGroupId) {
  const classGroup = state.classGroups.find((c) => c.id === classGroupId);
  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((t) => [t.id, t]));
  const classroomById = new Map(state.classrooms.map((c) => [c.id, c]));
  const slotById = new Map(state.slots.map((s) => [s.id, s]));
  const lookupSlotForDay = (day, slotId) => {
    const base = slotById.get(slotId);
    if (!base) return null;
    const tplId = state.dayTemplates?.[String(day)];
    const tpl = tplId && Array.isArray(state.templates) ? state.templates.find((t) => t.id === tplId) : null;
    if (!tpl || !Array.isArray(tpl.slots)) return base;
    const ov = tpl.slots.find((s) => s.shiftId === base.shiftId && s.position === base.position);
    return ov ? { ...base, start: ov.start, end: ov.end } : base;
  };

  const tz = isValidTimeZone(state.meta?.timezone) ? state.meta.timezone : "";
  const tzParam = tz ? `;TZID=${tz}` : "";

  const monday = referenceMonday(state.meta?.academicYear);
  const lessons = state.lessons.filter((lesson) => lesson.classGroupId === classGroupId);
  const activeDaySet = new Set(
    Array.isArray(state.activeDays) && state.activeDays.length > 0
      ? state.activeDays
      : Array.from({ length: Math.max(5, Math.min(7, state.schoolDays || 5)) }, (_, i) => i),
  );
  const dtstamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

  const calTitle = [state.meta?.schoolName, classGroup?.name ? `Расписание ${classGroup.name}` : "Расписание"]
    .filter(Boolean)
    .join(" — ");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Beta Schedule//School Timetable//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calTitle)}`,
  ];
  if (tz) {
    lines.push(`X-WR-TIMEZONE:${escapeText(tz)}`);
  }

  for (const lesson of lessons) {
    if (!activeDaySet.has(lesson.day)) continue;
    const slot = lookupSlotForDay(lesson.day, lesson.slotId);
    if (!slot) continue;
    const subject = subjectById.get(lesson.subjectId);
    const teacher = teacherById.get(lesson.teacherId);
    const classroom = classroomById.get(lesson.classroomId);
    const partner = lesson.mergedWithId
      ? state.lessons.find((l) => l.id === lesson.mergedWithId)
      : null;
    const partnerClass = partner
      ? state.classGroups.find((c) => c.id === partner.classGroupId)
      : null;

    const firstDate = new Date(monday);
    firstDate.setUTCDate(monday.getUTCDate() + lesson.day);
    const y = firstDate.getUTCFullYear();
    const m = firstDate.getUTCMonth() + 1;
    const d = firstDate.getUTCDate();

    const summary = [subject?.name ?? "Урок", teacher?.fullName].filter(Boolean).join(" — ");
    const description = [
      `Класс: ${classGroup?.name ?? ""}`,
      partnerClass ? `Совмещённый урок с ${partnerClass.name}` : "",
      classroom?.name ? `Кабинет: ${classroom.name}` : "",
      lesson.note,
    ]
      .filter(Boolean)
      .join("\n");

    const excludedDates = [
      ...new Set([...(lesson.cancelledDates ?? []), ...Object.keys(lesson.overrides ?? {})]),
    ].sort();

    lines.push(
      "BEGIN:VEVENT",
      `UID:${lesson.id}@beta-schedule`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART${tzParam}:${formatLocalDateTime(y, m, d, slot.start)}`,
      `DTEND${tzParam}:${formatLocalDateTime(y, m, d, slot.end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${DAY_CODES[lesson.day] ?? "MO"}`,
      ...excludedDates.map(
        (date) => `EXDATE${tzParam}:${date.replace(/-/g, "")}T${slot.start.replace(":", "")}00`,
      ),
      `SUMMARY:${escapeText(summary)}`,
      `LOCATION:${escapeText(classroom?.name ? `Каб. ${classroom.name}` : "")}`,
      `DESCRIPTION:${escapeText(description)}`,
      "END:VEVENT",
    );

    for (const [date, override] of Object.entries(lesson.overrides ?? {})) {
      if (lesson.cancelledDates?.includes(date)) continue;
      const dateText = date.replace(/-/g, "");
      const replacedSubject = subjectById.get(override.subjectId ?? lesson.subjectId);
      const replacedTeacher = teacherById.get(override.teacherId ?? lesson.teacherId);
      const replacedRoom = classroomById.get(override.classroomId ?? lesson.classroomId);
      const replacedNote = override.note ?? lesson.note;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${lesson.id}-${date}@beta-schedule`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART${tzParam}:${dateText}T${slot.start.replace(":", "")}00`,
        `DTEND${tzParam}:${dateText}T${slot.end.replace(":", "")}00`,
        `SUMMARY:${escapeText([replacedSubject?.name ?? "Урок", replacedTeacher?.fullName].filter(Boolean).join(" — "))}`,
        `LOCATION:${escapeText(replacedRoom?.name ? `Каб. ${replacedRoom.name}` : "")}`,
        `DESCRIPTION:${escapeText(
          [`Разовое изменение · Класс: ${classGroup?.name ?? ""}`, replacedNote]
            .filter(Boolean)
            .join("\n"),
        )}`,
        "END:VEVENT",
      );
    }
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
