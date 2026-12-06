import React, { useMemo } from "react";
import { FileDown, Printer, X } from "lucide-react";
import type { ScheduleState } from "../types.ts";
import { ALL_DAYS, getActiveDays } from "../lib/bells.ts";
import { buildPrintSheets, type PrintOptions } from "../lib/printLayout.ts";
import { PrintDocument } from "./PrintBoard.tsx";

interface PrintPreviewModalProps {
  state: ScheduleState;
  options: PrintOptions;
  onChange: (next: PrintOptions) => void;
  onTriggerPrint: () => void;
  onClose: () => void;
}

const selectClass =
  "rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

/**
 * Диалог предпросмотра печати и экспорта в PDF (Этап 5):
 * позволяет настроить период, смену, разрез (по классам / учителям / кабинетам),
 * плотность, максимум колонок на листе, Ч/Б режим и сразу увидеть листы A4 1-в-1 перед печатью.
 */
export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  state,
  options,
  onChange,
  onTriggerPrint,
  onClose,
}) => {
  const activeDays = useMemo(() => getActiveDays(state), [state]);
  const sheets = useMemo(() => buildPrintSheets(state, options), [state, options]);
  const shifts = useMemo(
    () => [...state.shifts].sort((a, b) => a.order - b.order),
    [state.shifts],
  );

  const patch = (partial: Partial<PrintOptions>) => onChange({ ...options, ...partial });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Предпросмотр печати и экспорт в PDF"
      className="screen-only fixed inset-0 z-50 flex flex-col bg-zinc-950/70 backdrop-blur-xs"
    >
      {/* Верхняя панель управления печатью и PDF */}
      <div className="border-b border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100">
              Печать и экспорт расписания в PDF (формат A4, альбомная ориентация)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Листов A4 к выводу: <b>{sheets.length}</b> · Для сохранения в файл выберите в системном окне принтер <b>«Сохранить как PDF»</b> — макет совпадает 1-в-1.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sheets.length === 0}
              onClick={onTriggerPrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3.5 py-2 text-xs font-extrabold text-sky-900 hover:bg-sky-100 disabled:opacity-40 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200"
              title="Откроет системное окно печати, где можно выбрать «Сохранить как PDF»"
            >
              <FileDown size={15} />
              Сохранить в PDF
            </button>
            <button
              type="button"
              disabled={sheets.length === 0}
              onClick={onTriggerPrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-sky-800 disabled:opacity-40"
            >
              <Printer size={15} />
              Печать ({sheets.length} л.)
            </button>
            <button
              type="button"
              aria-label="Закрыть предпросмотр печати"
              onClick={onClose}
              className="rounded-lg border border-zinc-300 p-2 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Фильтры и параметры макета A4 */}
        <div className="mx-auto mt-3 flex max-w-7xl flex-wrap items-center gap-2.5 border-t border-zinc-100 pt-2.5 text-xs dark:border-zinc-800">
          <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            Период:
            <select
              aria-label="Период печати"
              className={selectClass}
              value={options.period}
              onChange={(e) => patch({ period: e.target.value as PrintOptions["period"] })}
            >
              <option value="day">Один выбранный день</option>
              <option value="week">Вся учебная неделя ({activeDays.length} дн.)</option>
            </select>
          </label>

          {options.period === "day" ? (
            <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
              День:
              <select
                aria-label="День для печати"
                className={selectClass}
                value={options.day}
                onChange={(e) => patch({ day: Number(e.target.value) })}
              >
                {activeDays.map((d) => (
                  <option key={d} value={d}>
                    {ALL_DAYS[d]?.full}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            Смена:
            <select
              aria-label="Смена для печати"
              className={selectClass}
              value={options.shiftFilter}
              onChange={(e) => patch({ shiftFilter: e.target.value })}
            >
              <option value="both">Обе смены (1 и 2)</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  Только {s.name.toLowerCase()}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            Вид таблицы:
            <select
              aria-label="Вид печатной таблицы"
              className={selectClass}
              value={options.viewType}
              onChange={(e) => patch({ viewType: e.target.value as PrintOptions["viewType"] })}
            >
              <option value="classes">По классам</option>
              <option value="teachers">По учителям</option>
              <option value="classrooms">По кабинетам</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            Плотность:
            <select
              aria-label="Плотность печати"
              className={selectClass}
              value={options.density}
              onChange={(e) => {
                const nextDensity = e.target.value as PrintOptions["density"];
                patch({
                  density: nextDensity,
                  maxColumnsPerSheet:
                    nextDensity === "compact" && options.maxColumnsPerSheet === 6
                      ? 8
                      : nextDensity === "normal" && options.maxColumnsPerSheet === 8
                        ? 6
                        : options.maxColumnsPerSheet,
                });
              }}
            >
              <option value="normal">Обычный (крупнее шрифт)</option>
              <option value="compact">Компактный (больше колонок)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            Макс. колонок на лист:
            <select
              aria-label="Максимум колонок на один лист A4"
              className={selectClass}
              value={options.maxColumnsPerSheet}
              disabled={options.viewType === "classes"}
              title={
                options.viewType === "classes"
                  ? "Для вида «По классам» лист строится блоками по параллелям на одном листе — как на бумажном листе"
                  : undefined
              }
              onChange={(e) => patch({ maxColumnsPerSheet: Number(e.target.value) })}
            >
              <option value={5}>до 5 колонок</option>
              <option value={6}>до 6 колонок (рекомендуется)</option>
              <option value={7}>до 7 колонок</option>
              <option value={8}>до 8 колонок</option>
            </select>
          </label>
          {options.viewType === "classes" ? (
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Вид «По классам» печатается блоками по параллелям на одном листе — как на бумажном листе.
            </span>
          ) : null}

          <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={options.blackAndWhite}
              onChange={(e) => patch({ blackAndWhite: e.target.checked })}
              className="h-3.5 w-3.5 accent-sky-700"
            />
            Ч/Б режим без заливок
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={options.trimTrailingEmptySlots}
              onChange={(e) => patch({ trimTrailingEmptySlots: e.target.checked })}
              className="h-3.5 w-3.5 accent-sky-700"
            />
            Скрывать пустые хвостовые уроки
          </label>
        </div>
      </div>

      {/* Область предпросмотра листов A4 (светлые альбомные страницы на нейтральном сером столе) */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-zinc-200/90 p-4 sm:p-6 dark:bg-zinc-950/90">
        <PrintDocument state={state} options={options} previewMode />
      </div>
    </div>
  );
};
