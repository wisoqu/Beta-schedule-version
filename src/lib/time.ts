/** Работа со временем уроков: интервалы в минутах от полуночи. */

export interface TimeRange {
  start: number;
  end: number;
}

/** "08:30" → 510 (минут от полуночи). */
export function parseTime(value: string): number {
  const [hours, minutes] = value.split(":");
  const h = Number.parseInt(hours ?? "0", 10);
  const m = Number.parseInt(minutes ?? "0", 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/** 510 → "08:30". */
export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Пересекаются ли два интервала. */
export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Длительность интервала в минутах. */
export function rangeLength(range: TimeRange): number {
  return Math.max(0, range.end - range.start);
}

/** Сравнение времени в формате HH:MM (для сортировки слотов). */
export function compareTime(a: string, b: string): number {
  return parseTime(a) - parseTime(b);
}
