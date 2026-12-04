import React, { useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import {
  ALL_DAYS,
  defaultShiftBellConfig,
  formatTimeMaskInput,
  getActiveDays,
  normalizeTimeMaskOnBlur,
  recalculateShiftSlots,
  resetSingleSlotToGlobal,
  updateSlotWithCascade,
  validateBellSchedule,
} from "../lib/bells.ts";
import { parseTime } from "../lib/time.ts";
import type { LessonSlot, ShiftBellConfig } from "../types.ts";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

const COMMON_TIMEZONES = [
  { value: "Europe/Kaliningrad", label: "Калининград (UTC+2)" },
  { value: "Europe/Moscow", label: "Москва (UTC+3)" },
  { value: "Europe/Samara", label: "Самара (UTC+4)" },
  { value: "Asia/Yekaterinburg", label: "Екатеринбург (UTC+5)" },
  { value: "Asia/Omsk", label: "Омск (UTC+6)" },
  { value: "Asia/Novosibirsk", label: "Новосибирск / Красноярск (UTC+7)" },
  { value: "Asia/Irkutsk", label: "Иркутск (UTC+8)" },
  { value: "Asia/Yakutsk", label: "Якутск (UTC+9)" },
  { value: "Asia/Vladivostok", label: "Владивосток (UTC+10)" },
  { value: "Europe/Tallinn", label: "Таллин (Europe/Tallinn)" },
  { value: "Europe/Minsk", label: "Минск (UTC+3)" },
  { value: "Asia/Almaty", label: "Алматы (UTC+5)" },
];

export const BoardSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t, pushToast } = useUI();
  const { state, replaceState } = useScheduleStore();
  const [schoolName, setSchoolName] = useState(state.meta.schoolName);
  const [academicYear, setAcademicYear] = useState(state.meta.academicYear);
  const [timezone, setTimezone] = useState(state.meta.timezone || "Europe/Moscow");
  const [activeDays, setActiveDays] = useState<number[]>(() => getActiveDays(state));
  const [slots, setSlots] = useState<LessonSlot[]>(() => structuredClone(state.slots));
  const [cascadeShift, setCascadeShift] = useState(true);

  const shifts = useMemo(
    () => [...state.shifts].sort((a, b) => a.order - b.order),
    [state.shifts],
  );

  const [bellConfigs, setBellConfigs] = useState<Record<string, ShiftBellConfig>>(() => {
    const out: Record<string, ShiftBellConfig> = {};
    shifts.forEach((sh, i) => {
      const existing = state.bellConfigs?.[sh.id];
      const shSlots = state.slots.filter((s) => s.shiftId === sh.id);
      out[sh.id] = existing
        ? structuredClone(existing)
        : defaultShiftBellConfig(i, shSlots);
    });
    return out;
  });

  const [error, setError] = useState("");

  const validationIssues = useMemo(
    () => validateBellSchedule(slots, shifts),
    [slots, shifts],
  );
  const errors = validationIssues.filter((i) => i.severity === "error");
  const warnings = validationIssues.filter((i) => i.severity === "warning");

  const applyPresetDays = (count: 5 | 6 | 7) => {
    setActiveDays(Array.from({ length: count }, (_, i) => i));
  };

  const toggleDay = (idx: number) => {
    setActiveDays((prev) => {
      if (prev.includes(idx)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== idx);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const updateShiftConfig = (
    shiftId: string,
    patch: Partial<ShiftBellConfig>,
    forceResetManual = false,
  ) => {
    setBellConfigs((prev) => {
      const curr = prev[shiftId] ?? defaultShiftBellConfig(0);
      const nextCfg: ShiftBellConfig = { ...curr, ...patch };
      setSlots((prevSlots) => {
        const other = prevSlots.filter((s) => s.shiftId !== shiftId);
        const rebuilt = recalculateShiftSlots({
          shiftId,
          config: nextCfg,
          existingSlots: prevSlots.filter((s) => s.shiftId === shiftId),
          preserveSlotIds: state.slots.filter((s) => s.shiftId === shiftId),
          forceResetManual,
        });
        return [...other, ...rebuilt];
      });
      return { ...prev, [shiftId]: nextCfg };
    });
  };

  const save = () => {
    if (!schoolName.trim()) {
      setError("Укажите название образовательной организации.");
      return;
    }
    if (errors.length > 0) {
      setError(errors[0]!.message);
      return;
    }
    const prevActive = new Set(getActiveDays(state));
    const nextActive = new Set(activeDays);
    const hiddenDaysWithLessons = Array.from(prevActive).filter(
      (d) => !nextActive.has(d) && state.lessons.some((l) => l.day === d),
    );
    if (
      hiddenDaysWithLessons.length > 0 &&
      !window.confirm(
        "В скрытых днях недели уже есть уроки — они сохранятся в базе, но скроются с доски. Продолжить?",
      )
    ) {
      return;
    }
    const slotIds = new Set(slots.map((s) => s.id));
    const removed = state.lessons.filter((l) => !slotIds.has(l.slotId));
    if (
      removed.length > 0 &&
      !window.confirm(`Уменьшение числа звонков удалит уроки (${removed.length} шт.). Продолжить?`)
    ) {
      return;
    }

    const derivedSchoolDays =
      activeDays.length === 5 && activeDays.every((d, i) => d === i)
        ? 5
        : activeDays.length === 6 && activeDays.every((d, i) => d === i)
          ? 6
          : activeDays.length === 7
            ? 7
            : Math.max(5, Math.min(7, activeDays.length));

    replaceState({
      ...state,
      meta: {
        ...state.meta,
        schoolName: schoolName.trim(),
        academicYear: academicYear.trim(),
        timezone: timezone.trim() || "Europe/Moscow",
      },
      schoolDays: derivedSchoolDays,
      activeDays: [...activeDays].sort((a, b) => a - b),
      bellConfigs,
      slots,
      lessons: state.lessons.filter((l) => slotIds.has(l.slotId)),
    });
    pushToast("Настройки недели и звонков сохранены", "success");
    onClose();
  };

  return (
    <Modal
      title={t("settings.title")}
      subtitle="Гибкая учебная неделя (Пн–Вс) и двухуровневая настройка звонков и перемен (глобальные правила + ручные поправки)."
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
          >
            {t("action.cancel")}
          </button>
          <button
            type="button"
            disabled={errors.length > 0}
            onClick={save}
            className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-45"
          >
            {t("action.save")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        ) : null}

        {/* Организация и часовой пояс */}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              {t("settings.schoolName")}
            </span>
            <input
              className={inputClass}
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              {t("settings.academicYear")}
            </span>
            <input
              className={inputClass}
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
            />
          </label>
          <label className="block sm:col-span-3">
            <span className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              Часовой пояс (для ICS-подписки и календаря)
            </span>
            <select
              className={inputClass}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
              {!COMMON_TIMEZONES.some((tz) => tz.value === timezone) && timezone ? (
                <option value={timezone}>{timezone}</option>
              ) : null}
            </select>
          </label>
        </div>

        {/* Этап 2.1: Гибкая учебная неделя (Пн–Вс + пресеты 5/6/7 дней) */}
        <section className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                Учебная неделя ({activeDays.length} дн.)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Выберите пресет или отметьте произвольные дни (например, Пн–Сб без четверга или все 7 дней с кружками в Вс).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {([5, 6, 7] as const).map((preset) => {
                const isPresetActive =
                  activeDays.length === preset && activeDays.every((d, i) => d === i);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPresetDays(preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      isPresetActive
                        ? "border-sky-600 bg-sky-700 text-white"
                        : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    }`}
                  >
                    {preset === 5 ? "5 дней (Пн–Пт)" : preset === 6 ? "6 дней (Пн–Сб)" : "7 дней (Пн–Вс)"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
            {ALL_DAYS.map((d) => {
              const checked = activeDays.includes(d.index);
              return (
                <label
                  key={d.index}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                    checked
                      ? "border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-600 dark:bg-sky-950/50 dark:text-sky-200"
                      : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDay(d.index)}
                    className="h-3.5 w-3.5 accent-sky-700"
                  />
                  <span>{d.full}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Живые предупреждения и ошибки звонков */}
        {errors.length > 0 ? (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <p className="font-extrabold">Исправьте ошибки в расписании звонков:</p>
            <ul className="mt-1 list-disc pl-4">
              {errors.map((e, i) => (
                <li key={i}>{e.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {warnings.length > 0 ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
            <div>
              {warnings.map((w, i) => (
                <p key={i} className="font-medium">
                  {w.message}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {/* Переключатель каскадного сдвига */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
            Двухуровневая сетка звонков и перемен (глобально по умолчанию)
          </h3>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={cascadeShift}
              onChange={(e) => setCascadeShift(e.target.checked)}
              className="h-3.5 w-3.5 accent-sky-700"
            />
            Сдвигать следующие уроки автоматически при правке времени
          </label>
        </div>

        {/* Смены: глобальные параметры + таблица с ручными переопределениями */}
        {shifts.map((shift, sIdx) => {
          const cfg = bellConfigs[shift.id] ?? defaultShiftBellConfig(sIdx);
          const group = slots
            .filter((s) => s.shiftId === shift.id)
            .sort((a, b) => a.position - b.position);
          const manualCount = group.filter((s) => s.manual).length;

          return (
            <section
              key={shift.id}
              className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                <div>
                  <h4 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                    {shift.name}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Уровень 1 — формула смены; Уровень 2 — точечные правки отдельных уроков и перемен.
                  </p>
                </div>
                {manualCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => updateShiftConfig(shift.id, {}, true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <RotateCcw size={12} /> Сбросить все ручные правки ({manualCount})
                  </button>
                ) : null}
              </div>

              {/* Уровень 1: глобальные параметры смены */}
              <div className="mt-3 grid gap-2.5 sm:grid-cols-4">
                <label className="grid gap-1 text-xs font-semibold">
                  Начало 1-го урока
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="08:30"
                    className={`${inputClass} font-mono`}
                    value={cfg.startTime}
                    onChange={(e) => {
                      const masked = formatTimeMaskInput(e.target.value);
                      setBellConfigs((p) => ({ ...p, [shift.id]: { ...cfg, startTime: masked } }));
                      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(masked)) {
                        updateShiftConfig(shift.id, { startTime: masked });
                      }
                    }}
                    onBlur={(e) => {
                      const norm = normalizeTimeMaskOnBlur(
                        e.target.value,
                        sIdx === 0 ? "08:30" : "13:15",
                      );
                      updateShiftConfig(shift.id, { startTime: norm });
                    }}
                  />
                </label>

                <label className="grid gap-1 text-xs font-semibold">
                  Длительность урока (мин)
                  <input
                    type="number"
                    min={15}
                    max={120}
                    className={inputClass}
                    value={cfg.lessonDuration}
                    onChange={(e) =>
                      updateShiftConfig(shift.id, {
                        lessonDuration: Math.max(15, Math.min(120, Number(e.target.value) || 45)),
                      })
                    }
                  />
                </label>

                <label className="grid gap-1 text-xs font-semibold">
                  Обычная перемена (мин)
                  <input
                    type="number"
                    min={0}
                    max={90}
                    className={inputClass}
                    value={cfg.breakDuration}
                    onChange={(e) =>
                      updateShiftConfig(shift.id, {
                        breakDuration: Math.max(0, Math.min(90, Number(e.target.value) || 10)),
                      })
                    }
                  />
                </label>

                <label className="grid gap-1 text-xs font-semibold">
                  Уроков в сетке смены
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className={inputClass}
                    value={cfg.lessonsCount}
                    onChange={(e) =>
                      updateShiftConfig(shift.id, {
                        lessonsCount: Math.max(1, Math.min(20, Number(e.target.value) || 7)),
                      })
                    }
                  />
                </label>
              </div>

              {/* Большие перемены */}
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-900/70">
                <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                  Большие перемены:
                </span>
                {cfg.longBreaks.map((lb, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-0.5 dark:border-zinc-700 dark:bg-zinc-800"
                  >
                    после
                    <input
                      type="number"
                      min={1}
                      max={cfg.lessonsCount}
                      value={lb.afterPosition}
                      onChange={(e) => {
                        const next = cfg.longBreaks.map((item, k) =>
                          k === idx ? { ...item, afterPosition: Number(e.target.value) || 1 } : item,
                        );
                        updateShiftConfig(shift.id, { longBreaks: next });
                      }}
                      className="w-10 rounded border border-zinc-200 px-1 py-0.5 text-center font-mono dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    ур. —
                    <input
                      type="number"
                      min={5}
                      max={90}
                      value={lb.durationMinutes}
                      onChange={(e) => {
                        const next = cfg.longBreaks.map((item, k) =>
                          k === idx
                            ? { ...item, durationMinutes: Math.max(0, Number(e.target.value) || 15) }
                            : item,
                        );
                        updateShiftConfig(shift.id, { longBreaks: next });
                      }}
                      className="w-12 rounded border border-zinc-200 px-1 py-0.5 text-center font-mono dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    мин
                    <button
                      type="button"
                      onClick={() =>
                        updateShiftConfig(shift.id, {
                          longBreaks: cfg.longBreaks.filter((_, k) => k !== idx),
                        })
                      }
                      className="ml-0.5 text-zinc-400 hover:text-red-600"
                      title="Убрать большую перемену"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    updateShiftConfig(shift.id, {
                      longBreaks: [
                        ...cfg.longBreaks,
                        { afterPosition: Math.min(3, cfg.lessonsCount), durationMinutes: 20 },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-zinc-300 px-2 py-0.5 font-semibold text-sky-700 hover:bg-sky-50 dark:border-zinc-700 dark:text-sky-400"
                >
                  <Plus size={12} /> Добавить большую перемену
                </button>
                <button
                  type="button"
                  onClick={() => updateShiftConfig(shift.id, {})}
                  className="ml-auto inline-flex items-center gap-1 rounded-md bg-sky-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-800"
                >
                  <Sparkles size={11} /> Пересчитать неручные слоты
                </button>
              </div>

              {/* Уровень 2: Построчное расписание звонков с пометкой ручных правок */}
              <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead>
                    <tr className="bg-zinc-50 text-zinc-500 dark:bg-zinc-800/80 dark:text-zinc-400">
                      <th className="w-12 px-2.5 py-2">№</th>
                      <th className="px-2.5 py-2">Начало</th>
                      <th className="px-2.5 py-2">Конец</th>
                      <th className="px-2.5 py-2">Длит. / Перемена</th>
                      <th className="px-2.5 py-2">Статус</th>
                      <th className="w-10 px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((slot, idx) => {
                      const nextSlot = group[idx + 1];
                      const durMin = Math.max(0, parseTime(slot.end) - parseTime(slot.start));
                      const brkMin = nextSlot
                        ? Math.max(0, parseTime(nextSlot.start) - parseTime(slot.end))
                        : null;
                      const rowError = errors.some(
                        (e) => e.shiftId === shift.id && e.position === slot.position,
                      );

                      return (
                        <tr
                          key={slot.id}
                          className={`border-t border-zinc-100 dark:border-zinc-800 ${
                            rowError ? "bg-red-50/70 dark:bg-red-950/30" : ""
                          }`}
                        >
                          <td className="px-2.5 py-1.5 font-mono font-bold">{slot.position}</td>
                          <td className="px-2.5 py-1.5">
                            <input
                              aria-label={`Начало урока ${slot.position}`}
                              type="time"
                              className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                              value={slot.start}
                              onChange={(e) =>
                                setSlots((prev) =>
                                  updateSlotWithCascade({
                                    slots: prev,
                                    shiftId: shift.id,
                                    position: slot.position,
                                    patch: { start: e.target.value },
                                    cascade: cascadeShift,
                                  }),
                                )
                              }
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input
                              aria-label={`Конец урока ${slot.position}`}
                              type="time"
                              className="rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                              value={slot.end}
                              onChange={(e) =>
                                setSlots((prev) =>
                                  updateSlotWithCascade({
                                    slots: prev,
                                    shiftId: shift.id,
                                    position: slot.position,
                                    patch: { end: e.target.value },
                                    cascade: cascadeShift,
                                  }),
                                )
                              }
                            />
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                            <span>{durMin} мин</span>
                            {brkMin !== null ? (
                              <span className="ml-2 text-zinc-400">· пер. {brkMin} мин</span>
                            ) : null}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {slot.manual ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                                изменено вручную
                                <button
                                  type="button"
                                  title="Вернуть к глобальной формуле смены"
                                  onClick={() =>
                                    setSlots((prev) =>
                                      resetSingleSlotToGlobal({
                                        shiftId: shift.id,
                                        position: slot.position,
                                        config: cfg,
                                        slots: prev,
                                      }),
                                    )
                                  }
                                  className="underline hover:text-amber-700 dark:hover:text-white"
                                >
                                  сбросить
                                </button>
                              </span>
                            ) : (
                              <span className="text-[11px] text-zinc-400">по формуле</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            {slot.position === group.length && group.length > 1 ? (
                              <button
                                type="button"
                                aria-label={`Удалить строку ${slot.position}`}
                                onClick={() =>
                                  updateShiftConfig(shift.id, {
                                    lessonsCount: Math.max(1, group.length - 1),
                                  })
                                }
                                className="rounded p-1 text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                <Trash2 size={14} />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </Modal>
  );
};
