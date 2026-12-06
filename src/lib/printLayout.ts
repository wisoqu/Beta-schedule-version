import { dateForDay } from "./dates.ts";
import { isCancelled, lessonOnDate } from "./occurrence.ts";
import { activeTemplateForDay, effectiveSlotsForDay } from "./templates.ts";
import { ALL_DAYS, getActiveDays } from "./bells.ts";
import { getVisibleSlotCountForClassDay } from "./classSlots.ts";
import { sortClassroomsNaturally } from "./dictionaries.ts";
import { groupClassesByGrade } from "./parallelBlocks.ts";
import type { ScheduleState } from "../types.ts";

export type PrintPeriod = "day" | "week";
export type PrintShiftFilter = "first" | "second" | "both" | string;
export type PrintViewType = "classes" | "teachers" | "classrooms";
export type PrintDensity = "normal" | "compact";

export interface PrintOptions {
  period: PrintPeriod;
  /** Выбранный день недели (0..6), когда period === "day". */
  day: number;
  weekOffset: number;
  /** "both" или конкретный shiftId ("first" / "second"). */
  shiftFilter: PrintShiftFilter;
  viewType: PrintViewType;
  density: PrintDensity;
  /** Максимальное число колонок на одном листе A4 в альбомной ориентации (по умолчанию 6 в обычном и 8 в компактном режиме). */
  maxColumnsPerSheet: number;
  /** Строго чёрно-белый контрастный режим без цветовых заливок. */
  blackAndWhite: boolean;
  /** Скрывать пустые хвостовые слоты дня, в которых нет ни одного урока у сущностей текущего листа. */
  trimTrailingEmptySlots: boolean;
}

export interface PrintColumn {
  id: string;
  title: string;
  subtitle?: string;
}

export interface PrintCell {
  empty: boolean;
  cancelled?: boolean;
  overridden?: boolean;
  merged?: boolean;
  primaryText: string;
  secondaryText?: string;
  badgeText?: string;
  noteText?: string;
  accentTone?: "default" | "merged" | "changed";
}

export interface PrintRow {
  slotId: string;
  position: number;
  start: string;
  end: string;
  label?: string;
  cells: Record<string, PrintCell>;
}

/** Один блок листа «как на фото»: все классы одной параллели со своими строками уроков. */
export interface PrintBlock {
  grade: string;
  title: string;
  columns: PrintColumn[];
  rows: PrintRow[];
}

export interface PrintSheet {
  sheetNumber: number;
  totalSheets: number;
  day: number;
  dayName: string;
  dateFormatted: string;
  shiftId: string;
  shiftName: string;
  templateName?: string;
  viewTitle: string;
  chunkLabel?: string;
  columns: PrintColumn[];
  rows: PrintRow[];
  /** Блоки по параллелям для вида «По классам» (лист как на фото). Для других разрезов отсутствует. */
  blocks?: PrintBlock[];
  /** Заголовок листа как на фото: «Расписание уроков 1 смены на понедельник, 7 декабря». */
  photoTitle?: string;
  /** Короткое название смены для заголовка: «1 смены» / «2 смены». */
  shiftShortName?: string;
}

/**
 * Равномерное разбиение списка колонок по листам A4 (Этап 5):
 * не оставляет «огрызок» из 1–2 классов на последнем листе!
 * Например, при maxPerSheet = 6:
 * - 17 классов -> 3 листа -> [6, 6, 5] (вместо [6, 6, 5] или при max=8: 17 -> 3 листа -> [6, 6, 5] вместо [8, 8, 1]!)
 * - 13 классов при max=6 -> 3 листа -> [5, 4, 4] (вместо [6, 6, 1]!)
 * - 7 классов при max=6 -> 2 листа -> [4, 3] (вместо [6, 1]!)
 */
export function chunkColumnsUniformly<T>(items: readonly T[], maxPerSheet: number): T[][] {
  const safeMax = Math.max(1, Math.floor(maxPerSheet));
  const total = items.length;
  if (total === 0) return [];
  if (total <= safeMax) return [items.slice()];

  const sheetCount = Math.ceil(total / safeMax);
  const baseSize = Math.floor(total / sheetCount);
  const remainder = total % sheetCount;

  const chunks: T[][] = [];
  let cursor = 0;
  for (let i = 0; i < sheetCount; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    chunks.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  return chunks;
}

export function formatRuDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

const RU_MONTHS_GENITIVE = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

/** Дата как на фото: «7 декабря» (день без ведущего нуля + месяц родительным падежом). */
export function formatRuDayMonth(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return iso;
  const [, m, d] = parts as [number, number, number];
  const month = RU_MONTHS_GENITIVE[(m ?? 1) - 1] ?? "";
  return `${d} ${month}`;
}

/** Время как на фото: «8.00» из «08:00» (точка, без ведущего нуля у часов). */
export function formatPrintTime(time: string): string {
  const m = time.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return time;
  return `${Number(m[1])}.${m[2]}`;
}

/** Диапазон звонка как на фото: «8.00-8.40». */
export function formatPrintRange(start: string, end: string): string {
  return `${formatPrintTime(start)}-${formatPrintTime(end)}`;
}

/** Короткое название смены для заголовка листа: «1 смены» / «2 смены». */
export function shiftShortName(shiftName: string, shiftId?: string): string {
  const name = shiftName.trim().toLowerCase();
  if (name.includes("перв") || shiftId === "first") return "1 смены";
  if (name.includes("втор") || shiftId === "second") return "2 смены";
  return shiftName;
}

/** Заголовок листа как на фото: «Расписание уроков 1 смены на понедельник, 7 декабря». */
export function photoTitleForSheet(params: {
  shiftName: string;
  shiftId: string;
  dayName: string;
  dateIso: string;
}): string {
  const short = shiftShortName(params.shiftName, params.shiftId);
  const dayLower = params.dayName.trim().toLowerCase();
  return `Расписание уроков ${short} на ${dayLower}, ${formatRuDayMonth(params.dateIso)}`;
}

/**
 * Сокращает ФИО вида «Константинопольский Александр Сергеевич» до «Константинопольский А.С.»,
 * если оно записано полностью, а уже сокращённое оставляет как есть.
 */
export function compactTeacherName(fullName: string, compact: boolean): string {
  const trimmed = fullName.trim();
  if (!compact || !trimmed) return trimmed;
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 3 && !parts[1]!.includes(".")) {
    return `${parts[0]} ${parts[1]![0] ?? ""}.${parts[2]![0] ?? ""}.`;
  }
  return trimmed;
}

/**
 * Строит полный набор пронумерованных печатных листов A4 (альбомная ориентация)
 * для предпросмотра на экране и печати / сохранения в PDF 1-в-1.
 */
export function buildPrintSheets(state: ScheduleState, options: PrintOptions): PrintSheet[] {
  const activeDays = getActiveDays(state);
  const targetDays =
    options.period === "day"
      ? [options.day]
      : activeDays.length > 0
        ? activeDays
        : [0, 1, 2, 3, 4];

  const orderedShifts = [...state.shifts].sort((a, b) => a.order - b.order);
  const targetShifts =
    options.shiftFilter === "both"
      ? orderedShifts
      : orderedShifts.filter((s) => s.id === options.shiftFilter);

  const subjectById = new Map(state.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(state.teachers.map((t) => [t.id, t]));
  const classroomById = new Map(state.classrooms.map((r) => [r.id, r]));
  const classById = new Map(state.classGroups.map((c) => [c.id, c]));

  const rawSheets: Omit<PrintSheet, "sheetNumber" | "totalSheets">[] = [];

  for (const dayIdx of targetDays) {
    const dayName = ALL_DAYS[dayIdx]?.full ?? "Понедельник";
    const dateIso = dateForDay(dayIdx, options.weekOffset);
    const dateFormatted = formatRuDate(dateIso);
    const dayTpl = activeTemplateForDay(state, dayIdx);

    for (const shift of targetShifts) {
      const shiftSlots = effectiveSlotsForDay(state, dayIdx)
        .filter((s) => s.shiftId === shift.id)
        .sort((a, b) => a.position - b.position);

      if (shiftSlots.length === 0) continue;

      if (options.viewType === "classes") {
        const shiftClasses = state.classGroups
          .filter((c) => c.shiftId === shift.id)
          .sort((a, b) => a.order - b.order);
        if (shiftClasses.length === 0) continue;

        // Лист «как на фото»: классы группируются в блоки по параллелям
        // (5А–5Д, 7А–7Г, 9А–9Д, 10Ае/н…10Г, 11А–11Г), все блоки смены — на одном листе.
        const parallelBlocks = groupClassesByGrade(shiftClasses);

        const buildBlock = (block: (typeof parallelBlocks)[number]): PrintBlock => {
          const cols: PrintColumn[] = block.classes.map((cg) => ({
            id: cg.id,
            title: cg.name,
          }));
          const colIds = new Set(cols.map((c) => c.id));

          let maxRowPos = options.trimTrailingEmptySlots ? 0 : shiftSlots.length;
          if (options.trimTrailingEmptySlots) {
            for (const sl of shiftSlots) {
              const hasAnyLesson = state.lessons.some(
                (l) => l.day === dayIdx && l.slotId === sl.id && colIds.has(l.classGroupId),
              );
              if (hasAnyLesson && sl.position > maxRowPos) {
                maxRowPos = sl.position;
              }
            }
            if (maxRowPos === 0) {
              for (const col of cols) {
                const v = getVisibleSlotCountForClassDay({
                  state,
                  classGroupId: col.id,
                  day: dayIdx,
                  shiftSlots,
                });
                if (v > maxRowPos) maxRowPos = v;
              }
            }
          }

          const visibleSlots = shiftSlots.filter((s) => s.position <= Math.max(1, maxRowPos));
          const rows: PrintRow[] = visibleSlots.map((slot) => {
            const cells: Record<string, PrintCell> = {};
            for (const col of cols) {
              const lesson = state.lessons.find(
                (l) => l.day === dayIdx && l.slotId === slot.id && l.classGroupId === col.id,
              );

              if (!lesson) {
                // Пустая ячейка: подпись слота (например «Разговоры о важном») печатается в ячейке,
                // как на фото; иначе — прочерк «—».
                if (slot.label) {
                  cells[col.id] = { empty: false, primaryText: slot.label, accentTone: "default" };
                } else {
                  cells[col.id] = { empty: true, primaryText: "—" };
                }
                continue;
              }

              const shown = lessonOnDate(lesson, dateIso);
              const cancelled = isCancelled(lesson, dateIso);
              const overridden = Boolean(lesson.overrides?.[dateIso]);
              const sub = subjectById.get(shown.subjectId);
              const room = classroomById.get(shown.classroomId);

              // Как на фото: короткое название предмета + номер кабинета, без педагога.
              cells[col.id] = {
                empty: false,
                cancelled,
                overridden,
                merged: Boolean(lesson.mergedWithId),
                primaryText: sub?.shortName || sub?.name || "—",
                badgeText: room ? room.name : undefined,
                noteText: shown.note || undefined,
                accentTone: overridden ? "changed" : lesson.mergedWithId ? "merged" : "default",
              };
            }
            return {
              slotId: slot.id,
              position: slot.position,
              start: slot.start,
              end: slot.end,
              label: slot.label,
              cells,
            };
          });

          return { grade: block.grade, title: block.title, columns: cols, rows };
        };

        const printBlocks = parallelBlocks.map(buildBlock);
        // До 6 блоков на листе (3 ряда × 2 колонки) — вся смена из 5 параллелей помещается на один лист.
        const chunks = chunkColumnsUniformly(printBlocks, 6);
        const photoTitle = photoTitleForSheet({
          shiftName: shift.name,
          shiftId: shift.id,
          dayName,
          dateIso,
        });
        const shortShift = shiftShortName(shift.name, shift.id);

        for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
          const sheetBlocks = chunks[cIdx]!;
          const flatColumns = sheetBlocks.flatMap((b) => b.columns);
          const firstBlock = sheetBlocks[0]!;
          rawSheets.push({
            day: dayIdx,
            dayName,
            dateFormatted,
            shiftId: shift.id,
            shiftName: shift.name,
            templateName: dayTpl?.name,
            viewTitle: "По классам",
            chunkLabel:
              chunks.length > 1
                ? `Параллели ${sheetBlocks[0]?.title} – ${sheetBlocks[sheetBlocks.length - 1]?.title} (часть ${cIdx + 1} из ${chunks.length})`
                : undefined,
            columns: flatColumns,
            rows: firstBlock.rows,
            blocks: sheetBlocks,
            photoTitle,
            shiftShortName: shortShift,
          });
        }
      } else if (options.viewType === "teachers") {
        // Режим «По учителям»: колонки — учителя, ведущие уроки в этой смене (или все учителя, если уроков пока нет)
        const slotIdSet = new Set(shiftSlots.map((s) => s.id));
        const activeTeacherIds = new Set<string>();
        for (const l of state.lessons) {
          if (l.day === dayIdx && slotIdSet.has(l.slotId)) {
            const shown = lessonOnDate(l, dateIso);
            if (shown.teacherId) activeTeacherIds.add(shown.teacherId);
          }
        }
        const teachersList = (
          activeTeacherIds.size > 0
            ? state.teachers.filter((t) => activeTeacherIds.has(t.id))
            : state.teachers
        )
          .slice()
          .sort((a, b) => a.fullName.localeCompare(b.fullName, "ru"));

        if (teachersList.length === 0) continue;

        const teacherCols: PrintColumn[] = teachersList.map((t) => ({
          id: t.id,
          title: compactTeacherName(t.fullName, options.density === "compact"),
          subtitle: options.density === "normal" ? t.position : undefined,
        }));

        const chunks = chunkColumnsUniformly(teacherCols, options.maxColumnsPerSheet);
        for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
          const cols = chunks[cIdx]!;
          const colIds = new Set(cols.map((c) => c.id));

          let maxRowPos = options.trimTrailingEmptySlots ? 0 : shiftSlots.length;
          if (options.trimTrailingEmptySlots) {
            for (const sl of shiftSlots) {
              const hasAny = state.lessons.some((l) => {
                if (l.day !== dayIdx || l.slotId !== sl.id) return false;
                const sh = lessonOnDate(l, dateIso);
                return colIds.has(sh.teacherId);
              });
              if (hasAny && sl.position > maxRowPos) maxRowPos = sl.position;
            }
            if (maxRowPos === 0) maxRowPos = Math.min(6, shiftSlots.length);
          }

          const visibleSlots = shiftSlots.filter((s) => s.position <= Math.max(1, maxRowPos));
          const rows: PrintRow[] = visibleSlots.map((slot) => {
            const cells: Record<string, PrintCell> = {};
            for (const col of cols) {
              const matching = state.lessons.filter((l) => {
                if (l.day !== dayIdx || l.slotId !== slot.id) return false;
                return lessonOnDate(l, dateIso).teacherId === col.id;
              });
              if (matching.length === 0) {
                cells[col.id] = { empty: true, primaryText: "" };
                continue;
              }
              const first = matching[0]!;
              const shown = lessonOnDate(first, dateIso);
              const cancelled = matching.every((m) => isCancelled(m, dateIso));
              const classNames = matching
                .map((m) => classById.get(m.classGroupId)?.name ?? "")
                .filter(Boolean)
                .join(" + ");
              const sub = subjectById.get(shown.subjectId);
              const room = classroomById.get(shown.classroomId);

              cells[col.id] = {
                empty: false,
                cancelled,
                overridden: matching.some((m) => Boolean(m.overrides?.[dateIso])),
                merged: matching.length > 1 || Boolean(first.mergedWithId),
                primaryText: `${classNames} · ${sub?.name ?? "—"}`,
                badgeText: room ? `к.${room.name}` : undefined,
                noteText: shown.note || undefined,
              };
            }
            return {
              slotId: slot.id,
              position: slot.position,
              start: slot.start,
              end: slot.end,
              label: slot.label,
              cells,
            };
          });

          rawSheets.push({
            day: dayIdx,
            dayName,
            dateFormatted,
            shiftId: shift.id,
            shiftName: shift.name,
            templateName: dayTpl?.name,
            viewTitle: "По учителям",
            chunkLabel:
              chunks.length > 1 ? `Педагоги (часть ${cIdx + 1} из ${chunks.length})` : undefined,
            columns: cols,
            rows,
          });
        }
      } else {
        // Режим «По кабинетам»: задействованные в этот день кабинеты в естественном порядке (101, 201, 209А...)
        const slotIdSet = new Set(shiftSlots.map((s) => s.id));
        const usedRoomIds = new Set<string>();
        for (const l of state.lessons) {
          if (l.day === dayIdx && slotIdSet.has(l.slotId)) {
            const shown = lessonOnDate(l, dateIso);
            if (shown.classroomId) usedRoomIds.add(shown.classroomId);
          }
        }
        const sortedRooms = sortClassroomsNaturally(
          usedRoomIds.size > 0
            ? state.classrooms.filter((r) => usedRoomIds.has(r.id))
            : state.classrooms.slice(0, 12),
        );
        if (sortedRooms.length === 0) continue;

        const roomCols: PrintColumn[] = sortedRooms.map((r) => ({
          id: r.id,
          title: `Каб. ${r.name}`,
          subtitle: options.density === "normal" ? r.role : undefined,
        }));

        const chunks = chunkColumnsUniformly(roomCols, options.maxColumnsPerSheet);
        for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
          const cols = chunks[cIdx]!;
          const colIds = new Set(cols.map((c) => c.id));

          let maxRowPos = options.trimTrailingEmptySlots ? 0 : shiftSlots.length;
          if (options.trimTrailingEmptySlots) {
            for (const sl of shiftSlots) {
              const hasAny = state.lessons.some((l) => {
                if (l.day !== dayIdx || l.slotId !== sl.id) return false;
                return colIds.has(lessonOnDate(l, dateIso).classroomId);
              });
              if (hasAny && sl.position > maxRowPos) maxRowPos = sl.position;
            }
            if (maxRowPos === 0) maxRowPos = Math.min(6, shiftSlots.length);
          }

          const visibleSlots = shiftSlots.filter((s) => s.position <= Math.max(1, maxRowPos));
          const rows: PrintRow[] = visibleSlots.map((slot) => {
            const cells: Record<string, PrintCell> = {};
            for (const col of cols) {
              const matching = state.lessons.filter((l) => {
                if (l.day !== dayIdx || l.slotId !== slot.id) return false;
                return lessonOnDate(l, dateIso).classroomId === col.id;
              });
              if (matching.length === 0) {
                cells[col.id] = { empty: true, primaryText: "" };
                continue;
              }
              const first = matching[0]!;
              const shown = lessonOnDate(first, dateIso);
              const cancelled = matching.every((m) => isCancelled(m, dateIso));
              const classNames = matching
                .map((m) => classById.get(m.classGroupId)?.name ?? "")
                .filter(Boolean)
                .join(" + ");
              const sub = subjectById.get(shown.subjectId);
              const teacher = teacherById.get(shown.teacherId);

              cells[col.id] = {
                empty: false,
                cancelled,
                overridden: matching.some((m) => Boolean(m.overrides?.[dateIso])),
                merged: matching.length > 1 || Boolean(first.mergedWithId),
                primaryText: `${classNames} · ${sub?.shortName || sub?.name || "—"}`,
                secondaryText: teacher
                  ? compactTeacherName(teacher.fullName, true)
                  : undefined,
                noteText: shown.note || undefined,
              };
            }
            return {
              slotId: slot.id,
              position: slot.position,
              start: slot.start,
              end: slot.end,
              label: slot.label,
              cells,
            };
          });

          rawSheets.push({
            day: dayIdx,
            dayName,
            dateFormatted,
            shiftId: shift.id,
            shiftName: shift.name,
            templateName: dayTpl?.name,
            viewTitle: "По кабинетам",
            chunkLabel:
              chunks.length > 1
                ? `${cols[0]?.title} — ${cols[cols.length - 1]?.title} (часть ${cIdx + 1} из ${chunks.length})`
                : undefined,
            columns: cols,
            rows,
          });
        }
      }
    }
  }

  const totalSheets = rawSheets.length;
  return rawSheets.map((sh, idx) => ({
    ...sh,
    sheetNumber: idx + 1,
    totalSheets,
  }));
}
