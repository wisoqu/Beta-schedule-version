import type { ScheduleState } from "../types.ts";
import { migrateScheduleState } from "../../shared/migrate.mjs";

const STORAGE_KEY = "school-schedule-beta:v1";

function isScheduleState(value: unknown): value is ScheduleState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ScheduleState>;
  return (
    Array.isArray(candidate.lessons) &&
    Array.isArray(candidate.classGroups) &&
    Array.isArray(candidate.teachers) &&
    Array.isArray(candidate.classrooms) &&
    Array.isArray(candidate.subjects) &&
    Array.isArray(candidate.shifts) &&
    Array.isArray(candidate.slots)
  );
}

/** Читает расписание из localStorage; при повреждении — null. */
export function loadState(): ScheduleState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isScheduleState(parsed)) return null;
    return migrateScheduleState({
      ...parsed,
      acknowledged: Array.isArray(parsed.acknowledged) ? parsed.acknowledged : [],
      schoolDays: typeof parsed.schoolDays === "number" ? parsed.schoolDays : 5,
    }) as ScheduleState;
  } catch {
    return null;
  }
}

/** Сохраняет расписание в localStorage. Ошибки квоты игнорируются. */
export function saveState(state: ScheduleState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Приватный режим или переполнение — работаем без сохранения.
  }
}

export function clearState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export { STORAGE_KEY };
