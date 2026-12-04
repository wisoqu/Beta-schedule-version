/** Дата выбранного дня выбранной недели в местном часовом поясе. */
export function dateForDay(day: number, weekOffset = 0): string {
  const date = new Date();
  const weekday = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - weekday + day + weekOffset * 7);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
