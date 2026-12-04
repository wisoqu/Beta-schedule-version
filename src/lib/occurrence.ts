import type { Lesson } from "../types.ts";
/** An occurrence inherits the weekly lesson except for fields explicitly replaced on that date. */
export function lessonOnDate(lesson: Lesson, date: string): Lesson {
  return { ...lesson, ...lesson.overrides?.[date] };
}
export function isCancelled(lesson: Lesson, date: string): boolean {
  return lesson.cancelledDates?.includes(date) ?? false;
}
