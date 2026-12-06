import { extractClassGrade } from "./bells.ts";
import type { ClassGroup } from "../types.ts";

/** Один блок доски/печати: все классы одной параллели (например 5А–5Д). */
export interface ParallelBlock {
  /** Параллель как строка ("5", "10", ...). Пустая строка — классы без номера. */
  grade: string;
  /** Заголовок блока для доски и печати, например «5-е классы». */
  title: string;
  /** Классы блока, отсортированные по order. */
  classes: ClassGroup[];
}

/**
 * Заголовок параллели по-русски.
 * Для 5–11 классов: «5-е классы», «10-е классы». Для 1–4: «1-й класс» и т.д.
 * Классы без номера: «Без параллели».
 */
export function gradeTitle(grade: string): string {
  const g = grade.trim();
  if (!g) return "Без параллели";
  const n = Number(g);
  if (Number.isInteger(n) && n >= 1 && n <= 4) return `${g}-й класс`;
  if (Number.isInteger(n) && n >= 5) return `${g}-е классы`;
  return `Параллель ${g}`;
}

/**
 * Группирует классы смены в блоки по параллелям (как на бумажном листе:
 * 5А–5Д, 7А–7Г, 9А–9Д, 10Ае/н…10Г, 11А–11Г).
 * Блоки сортируются по параллели по возрастанию (5, 7, 9, 10, 11),
 * классы внутри блока — по order. Классы без номера идут последним блоком.
 */
export function groupClassesByGrade(classes: readonly ClassGroup[]): ParallelBlock[] {
  const byGrade = new Map<string, ClassGroup[]>();
  for (const cg of classes) {
    const grade = extractClassGrade(cg.name);
    const list = byGrade.get(grade) ?? [];
    list.push(cg);
    byGrade.set(grade, list);
  }
  const grades = Array.from(byGrade.keys()).sort((a, b) => {
    if (a === "" && b === "") return 0;
    if (a === "") return 1;
    if (b === "") return -1;
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b, "ru");
  });
  return grades.map((grade) => ({
    grade,
    title: gradeTitle(grade),
    classes: [...(byGrade.get(grade) ?? [])].sort((a, b) => a.order - b.order),
  }));
}
