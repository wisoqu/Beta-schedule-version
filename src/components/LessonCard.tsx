import React from "react";
import { AlertTriangle, Users } from "lucide-react";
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
  merged?: boolean;
  mergedLabel?: string;
  span?: number;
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
  merged = false,
  mergedLabel,
  span = 1,
  className = "",
  style,
  onPointerDown,
  onClick,
  onKeyDown,
}) => {
  const subjectName = subject?.name ?? "—";
  const teacherName = teacher?.fullName ?? "";
  const roomName = classroom?.name ?? "";

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onKeyDown={onKeyDown}
      style={style}
      className={`lesson-card group relative flex h-full w-full flex-col justify-between gap-1 overflow-hidden rounded-xl border px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-sky-600 ${
        conflict
          ? "border-red-400 bg-red-50/90 dark:border-red-500/70 dark:bg-red-950/60"
          : "border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-800/90"
      } ${cancelled ? "opacity-60 saturate-50" : ""} ${dimmed ? "opacity-35 saturate-50" : "hover:border-zinc-400 hover:shadow-md dark:hover:border-zinc-500"} ${className}`}
    >
      {cancelled ? (
        <span className="text-sm font-bold text-red-700 dark:text-red-300">Отменено</span>
      ) : changed ? (
        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
          Разовое изменение
        </span>
      ) : null}

      <div className="flex items-start justify-between gap-1">
        <span
          className={`text-sm font-bold leading-tight ${span > 1 ? "text-sm" : ""}`}
          title={subjectName}
        >
          {subjectName}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {conflict ? (
            <AlertTriangle size={14} className="mt-0.5 text-red-500" aria-label="conflict" />
          ) : null}
          {merged ? (
            <Users size={14} className="mt-0.5 text-sky-500" aria-label="merged" />
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {teacherName ? (
          <span className="line-clamp-2 text-xs leading-tight text-zinc-600 dark:text-zinc-300">
            {teacherName}
          </span>
        ) : (
          <span className="text-[11px] italic leading-tight text-amber-600 dark:text-amber-400">
            педагог не назначен
          </span>
        )}
        {roomName ? (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-zinc-700 dark:bg-zinc-700/70 dark:text-zinc-200">
            {roomName}
          </span>
        ) : (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            кабинет не назначен
          </span>
        )}
      </div>

      {merged || note ? (
        <div className="flex flex-col gap-0.5">
          {merged && mergedLabel ? (
            <span className="truncate text-[10px] font-semibold text-sky-700 dark:text-sky-300">
              совмещёнка · {mergedLabel}
            </span>
          ) : null}
          {note && !(merged && note === "Совмещённый урок") ? (
            <span className="truncate text-[10px] text-zinc-500 dark:text-zinc-400" title={note}>
              {note}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
