import React, { useMemo } from "react";
import type { ScheduleState } from "../types.ts";
import { useUI } from "../store/ui.tsx";
import { buildPrintSheets, type PrintOptions, type PrintSheet } from "../lib/printLayout.ts";

interface PrintSheetViewProps {
  schoolName: string;
  academicYear: string;
  description?: string;
  sheet: PrintSheet;
  density: PrintOptions["density"];
  blackAndWhite: boolean;
  /** Если true — рендерится как карточка экранного предпросмотра с рамкой листа A4. */
  previewMode?: boolean;
}

/**
 * Единая разметка одного листа A4 (альбомная ориентация), используемая 1-в-1
 * как в диалоге предпросмотра на экране, так и при физической печати / сохранении в PDF.
 */
export const PrintSheetView: React.FC<PrintSheetViewProps> = ({
  schoolName,
  academicYear,
  description,
  sheet,
  density,
  blackAndWhite,
  previewMode = false,
}) => {
  const { t } = useUI();
  const isCompact = density === "compact";
  const cellPad = isCompact ? "px-1 py-0.5" : "px-1.5 py-1";
  const baseFont = isCompact ? "text-[9px] leading-tight" : "text-[10px] leading-snug";
  const headerBg = blackAndWhite ? "bg-white" : "bg-zinc-100";

  // Равномерная ширина всех предметных колонок на листе
  const colWidthPct = sheet.columns.length > 0 ? `${(88 / sheet.columns.length).toFixed(2)}%` : "auto";

  return (
    <section
      className={`print-page font-sans text-black ${
        previewMode
          ? "mx-auto w-full max-w-[1080px] rounded-xl border border-zinc-300 bg-white p-5 shadow-md"
          : "bg-white"
      }`}
    >
      {/* Шапка каждого печатного листа */}
      <header className="mb-2 flex items-end justify-between gap-3 border-b-2 border-black pb-1.5">
        <div className="min-w-0">
          <h1 className="text-sm font-extrabold uppercase tracking-tight text-black sm:text-base">
            {schoolName} — {t("board.printTitle")}
          </h1>
          <p className="mt-0.5 text-[10.5px] font-medium text-zinc-800">
            <span className="font-bold">{sheet.dayName}</span> ({sheet.dateFormatted}) ·{" "}
            <span className="font-semibold">{sheet.shiftName}</span> · {sheet.viewTitle}
            {sheet.chunkLabel ? ` · ${sheet.chunkLabel}` : ""}
            {sheet.templateName ? ` · Режим звонков: ${sheet.templateName}` : ""} · Уч. год{" "}
            {academicYear}
          </p>
          {description && !isCompact ? (
            <p className="text-[9.5px] text-zinc-600">{description}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right text-[10px] text-zinc-800">
          <div className="font-bold">
            Лист {sheet.sheetNumber} из {sheet.totalSheets}
          </div>
          <div className="text-[9px] text-zinc-600">
            Сформировано: {new Date().toLocaleDateString("ru-RU")}
          </div>
        </div>
      </header>

      {/* Таблица расписания с повторяемой левой колонкой номеров и времени звонков */}
      <table className={`print-table w-full table-fixed border-collapse border border-black ${baseFont}`}>
        <colgroup>
          <col style={{ width: "4%" }} />
          <col style={{ width: "8%" }} />
          {sheet.columns.map((col) => (
            <col key={col.id} style={{ width: colWidthPct }} />
          ))}
        </colgroup>
        <thead>
          <tr className={headerBg}>
            <th className={`border border-black ${cellPad} text-center font-extrabold`}>№</th>
            <th className={`border border-black ${cellPad} text-center font-extrabold`}>Звонки</th>
            {sheet.columns.map((col) => (
              <th
                key={col.id}
                className={`border border-black ${cellPad} text-center font-extrabold break-words`}
              >
                <div>{col.title}</div>
                {col.subtitle ? (
                  <div className="font-normal text-[8.5px] text-zinc-600">{col.subtitle}</div>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row) => (
            <tr key={row.slotId} className="print-row break-inside-avoid">
              <td className={`border border-black ${cellPad} text-center font-mono font-extrabold`}>
                {row.position}
              </td>
              <td className={`border border-black ${cellPad} text-center font-mono text-[9px]`}>
                <div>
                  {row.start}–{row.end}
                </div>
                {row.label ? (
                  <div className="mt-0.5 font-sans text-[8px] leading-tight break-words text-zinc-700">
                    {row.label}
                  </div>
                ) : null}
              </td>

              {sheet.columns.map((col) => {
                const cell = row.cells[col.id];
                if (!cell || cell.empty) {
                  return <td key={col.id} className={`border border-black ${cellPad} align-top`} />;
                }

                const cellTone =
                  !blackAndWhite && cell.accentTone === "changed"
                    ? "bg-amber-50/70"
                    : !blackAndWhite && cell.accentTone === "merged"
                      ? "bg-sky-50/50"
                      : "";

                return (
                  <td
                    key={col.id}
                    className={`border border-black ${cellPad} align-top break-words ${cellTone}`}
                  >
                    {cell.cancelled ? (
                      <div className="font-bold uppercase text-zinc-600 line-through break-words">
                        {cell.primaryText} — ОТМЕНЕНО
                      </div>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0.5">
                          <span className="font-bold text-black break-words">{cell.primaryText}</span>
                          {cell.badgeText ? (
                            <span className="shrink-0 rounded border border-black/60 px-1 font-mono text-[8.5px] font-bold text-black">
                              {cell.badgeText}
                            </span>
                          ) : null}
                        </div>
                        {cell.secondaryText ? (
                          <div className="text-[9px] text-zinc-800 break-words">
                            {cell.secondaryText}
                          </div>
                        ) : null}
                        {cell.overridden ? (
                          <div className="text-[8px] font-bold uppercase tracking-tight text-black">
                            Замена на дату
                          </div>
                        ) : null}
                        {cell.noteText ? (
                          <div className="text-[8px] italic text-zinc-700 break-words">
                            {cell.noteText}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Подвал каждого печатного листа */}
      <footer className="mt-2.5 flex items-center justify-between gap-4 text-[9.5px] text-zinc-800">
        <span>Заместитель директора по УВР: ____________________ / ________________ /</span>
        <span>
          Утверждаю: Директор ____________________ · Стр. {sheet.sheetNumber} / {sheet.totalSheets}
        </span>
      </footer>
    </section>
  );
};

interface PrintDocumentProps {
  state: ScheduleState;
  options: PrintOptions;
  previewMode?: boolean;
}

/**
 * Полный многостраничный документ расписания (рендерит все листы по настройкам `options`).
 */
export const PrintDocument: React.FC<PrintDocumentProps> = ({
  state,
  options,
  previewMode = false,
}) => {
  const sheets = useMemo(() => buildPrintSheets(state, options), [state, options]);

  if (sheets.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
        По выбранным фильтрам (период / смена / разрез) нет данных для печати.
      </div>
    );
  }

  return (
    <div className={previewMode ? "flex flex-col gap-6" : ""}>
      {sheets.map((sheet) => (
        <PrintSheetView
          key={`${sheet.day}-${sheet.shiftId}-${sheet.sheetNumber}`}
          schoolName={state.meta.schoolName}
          academicYear={state.meta.academicYear}
          description={state.meta.description}
          sheet={sheet}
          density={options.density}
          blackAndWhite={options.blackAndWhite}
          previewMode={previewMode}
        />
      ))}
    </div>
  );
};

/** Совместимая обёртка для одиночного вызова. */
export const PrintBoard: React.FC<{
  state: ScheduleState;
  day: number;
  weekOffset: number;
  shiftId: string;
}> = ({ state, day, weekOffset, shiftId }) => (
  <PrintDocument
    state={state}
    options={{
      period: "day",
      day,
      weekOffset,
      shiftFilter: shiftId,
      viewType: "classes",
      density: "normal",
      maxColumnsPerSheet: 6,
      blackAndWhite: false,
      trimTrailingEmptySlots: true,
    }}
  />
);
