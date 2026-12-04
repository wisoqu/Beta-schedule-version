import React from "react";
import { AlertTriangle, Check, ChevronRight, ShieldCheck } from "lucide-react";
import type { Conflict, ScheduleState } from "../types.ts";
import { useUI } from "../store/ui.tsx";

interface ConflictPanelProps {
  state: ScheduleState;
  active: Conflict[];
  acknowledged: Conflict[];
  onAcknowledge: (key: string) => void;
  onUnacknowledge: (key: string) => void;
  onFocus: (conflict: Conflict) => void;
  onClose?: () => void;
}

const TYPE_LABEL: Record<Conflict["type"], string> = {
  teacher: "conflicts.teacher",
  classroom: "conflicts.classroom",
  class: "conflicts.class",
};

export const ConflictPanel: React.FC<ConflictPanelProps> = ({
  state,
  active,
  acknowledged,
  onAcknowledge,
  onUnacknowledge,
  onFocus,
  onClose,
}) => {
  const { t } = useUI();

  const slotById = new Map(state.slots.map((slot) => [slot.id, slot]));

  const renderRow = (conflict: Conflict, isAcknowledged: boolean) => {
    const slot = slotById.get(conflict.slotId);
    const startLabel = conflict.start || slot?.start || "";
    const endLabel = conflict.end || slot?.end || "";
    const classes = conflict.classNames.join(", ");
    return (
      <li
        key={conflict.key}
        className={`rounded-xl border px-3 py-2.5 ${
          isAcknowledged
            ? "border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/50"
            : "border-red-200 bg-red-50/80 dark:border-red-900/60 dark:bg-red-950/40"
        }`}
      >
        <div className="flex items-start gap-2">
          {isAcknowledged ? (
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-500" />
          ) : (
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-red-500" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold leading-snug">
              {t(TYPE_LABEL[conflict.type] as Parameters<typeof t>[0])}
            </p>
            <p className="mt-0.5 text-[12px] leading-snug text-zinc-600 dark:text-zinc-400">
              {conflict.detail}
            </p>
            <p className="mt-1 font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
              {classes} · {t(`day.short.${["mon", "tue", "wed", "thu", "fri", "sat"][conflict.day] ?? "mon"}` as Parameters<typeof t>[0])}
              {startLabel && endLabel ? ` · ${startLabel}–${endLabel}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {!isAcknowledged ? (
                <>
                  <button
                    type="button"
                    onClick={() => onFocus(conflict)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight size={12} />
                    {t("conflicts.fix")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onAcknowledge(conflict.key)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                  >
                    <Check size={12} />
                    {t("conflicts.acknowledge")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onUnacknowledge(conflict.key)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-medium transition hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  {t("conflicts.unacknowledge")}
                </button>
              )}
            </div>
          </div>
        </div>
      </li>
    );
  };

  return (
    <aside className="screen-only flex h-full w-full flex-col border-l border-zinc-200 bg-white/70 dark:border-zinc-800 dark:bg-zinc-900/60">
      <header className="flex items-start justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold">
            {t("conflicts.title")}
            {active.length > 0 ? (
              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {active.length}
              </span>
            ) : null}
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            Выбранная неделя · проверка педагогов, кабинетов и классов
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 px-2 py-1 text-[11px] text-zinc-500 transition hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800"
          >
            {t("action.close")}
          </button>
        ) : null}
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {active.length === 0 ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-3 text-[12px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            {t("conflicts.empty")}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">{active.map((c) => renderRow(c, false))}</ul>
        )}

        {acknowledged.length > 0 ? (
          <div className="mt-4">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              {t("conflicts.acknowledged")}
            </h3>
            <ul className="flex flex-col gap-2">
              {acknowledged.map((c) => renderRow(c, true))}
            </ul>
          </div>
        ) : null}
      </div>
    </aside>
  );
};
