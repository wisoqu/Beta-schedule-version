import React from "react";
import { AlertTriangle, GripVertical, Users } from "lucide-react";
import type { Classroom, Subject, Teacher } from "../types.ts";

interface LessonCardProps {
  subject?: Subject;
  teacher?: Teacher;
  classroom?: Classroom;
  note?: string;
  conflict?: boolean;
  cancelled?: boolean;
  changed?: boolean;
  dimmed?: boolean;
  dragging?: boolean;
  merged?: boolean;
  mergedLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onClick?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
}

export const LessonCard: React.FC<LessonCardProps> = ({
  subject,
  teacher,
  classroom,
  note = "",
  conflict = false,
  cancelled = false,
  changed = false,
  dimmed = false,
  dragging = false,
  merged = false,
  mergedLabel,
  className = "",
  style,
  onPointerDown,
  onClick,
  onKeyDown,
}) => {
  const subjectName = subject?.name ?? "—";
  const teacherName = teacher?.fullName ?? "";
  const roomName = classroom?.name ?? "";

  const accentBorder = conflict
    ? "border-l-red-500 border-red-300 bg-red-50/95 dark:border-red-500/70 dark:bg-red-950/60"
    : cancelled
      ? "border-l-zinc-400 border-zinc-200 bg-zinc-100/80 dark:border-zinc-700 dark:bg-zinc-800/50"
      : changed
        ? "border-l-amber-500 border-amber-300 bg-amber-50/70 dark:border-amber-600/70 dark:bg-amber-950/40"
        : merged
          ? "border-l-sky-500 border-sky-200 bg-sky-50/60 dark:border-sky-600/60 dark:bg-sky-950/35"
          : "border-l-indigo-500 border-zinc-200/90 bg-white dark:border-zinc-700 dark:bg-zinc-800/95";

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onKeyDown={onKeyDown}
      style={style}
      className={`lesson-card group relative flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden rounded-lg border border-l-[3px] px-2 py-1.5 text-left shadow-xs focus-visible:outline-2 focus-visible:outline-sky-600 ${accentBorder} ${
        cancelled ? "opacity-65" : ""
      } ${dragging ? "opacity-35 ring-2 ring-sky-400" : ""} ${
        dimmed
          ? "opacity-30 saturate-50"
          : "hover:border-zinc-400 hover:shadow-sm dark:hover:border-zinc-500"
      } ${className}`}
    >
      {/* Строка 1: Предмет + бейдж кабинета + индикаторы */}
      <div className="flex items-start justify-between gap-1">
        <div className="flex min-w-0 items-center gap-0.5">
          <GripVertical
            size={12}
            aria-hidden="true"
            className="-ml-0.5 shrink-0 text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 dark:text-zinc-500"
          />
          <span
            className={`truncate text-[12.5px] font-bold leading-snug text-zinc-900 dark:text-zinc-100 ${
              cancelled ? "line-through" : ""
            }`}
            title={subjectName}
          >
            {subjectName}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {conflict ? (
            <AlertTriangle size={13} className="text-red-500" aria-label="Накладка" />
          ) : null}
          {merged ? (
            <Users size={12} className="text-sky-600 dark:text-sky-400" aria-label="Совмещёнка" />
          ) : null}
          {roomName ? (
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100">
              {roomName}
            </span>
          ) : (
            <span className="rounded bg-amber-100/90 px-1 py-0.5 text-[10px] font-semibold leading-none text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
              без каб.
            </span>
          )}
        </div>
      </div>

      {/* Строка 2: Педагог и статусы (разовое изменение / отменено / совмещёнка / заметка) */}
      <div className="flex items-center justify-between gap-1 text-[11px] leading-tight">
        {teacherName ? (
          <span className="truncate text-zinc-600 dark:text-zinc-300" title={teacherName}>
            {teacherName}
          </span>
        ) : (
          <span className="truncate italic text-amber-700 dark:text-amber-400">
            педагог не назначен
          </span>
        )}

        {cancelled ? (
          <span className="shrink-0 rounded bg-red-100 px-1 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/60 dark:text-red-200">
            Отменено
          </span>
        ) : changed ? (
          <span className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
            Разовое изменение
          </span>
        ) : merged && mergedLabel ? (
          <span className="shrink-0 rounded bg-sky-100 px-1 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
            +{mergedLabel}
          </span>
        ) : null}
      </div>

      {note && !(merged && note === "Совмещённый урок") ? (
        <div className="truncate text-[10px] leading-tight text-zinc-500 dark:text-zinc-400" title={note}>
          {note}
        </div>
      ) : null}
    </div>
  );
};
