/** Дата выбранного дня выбранной недели в местном часовом поясе. */
export function dateForDay(day: number, weekOffset = 0): string {
  const date = new Date();
  const weekday = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - weekday + day + weekOffset * 7);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export interface CalendarPosition {
  day: number;
  weekOffset: number;
}

/**
 * Начальная позиция доски: сегодня, если сегодня учебный день; ближайший
 * следующий учебный день этой недели; в выходные после последнего учебного
 * дня — понедельник следующей недели.
 */
export function initialCalendarPosition(
  activeDays: number[],
  now: Date = new Date(),
): CalendarPosition {
  const days = Array.from(
    new Set(activeDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
  ).sort((a, b) => a - b);
  if (days.length === 0) return { day: 0, weekOffset: 0 };
  const weekday = (now.getDay() + 6) % 7;
  if (days.includes(weekday)) return { day: weekday, weekOffset: 0 };
  const next = days.find((d) => d > weekday);
  if (next !== undefined) return { day: next, weekOffset: 0 };
  return { day: days[0]!, weekOffset: 1 };
}

/** Человекочитаемый диапазон недели: «21–25 дек.» с учётом разных месяцев. */
export function formatWeekRange(activeDays: number[], weekOffset: number): string {
  if (activeDays.length === 0) return "";
  const parseIso = (iso: string): Date => {
    const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const dayMonth = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
  const first = parseIso(dateForDay(activeDays[0]!, weekOffset));
  const last = parseIso(dateForDay(activeDays[activeDays.length - 1]!, weekOffset));
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    const month = new Intl.DateTimeFormat("ru-RU", { month: "short" }).format(first);
    return `${first.getDate()}–${last.getDate()} ${month}`;
  }
  return `${dayMonth.format(first)} – ${dayMonth.format(last)}`;
}
