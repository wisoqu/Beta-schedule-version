import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { makeId } from "../lib/ids.ts";
import type { LessonSlot } from "../types.ts";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900";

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
  const { t } = useUI();
  const { state, replaceState } = useScheduleStore();
  const [schoolName, setSchoolName] = useState(state.meta.schoolName);
  const [academicYear, setAcademicYear] = useState(state.meta.academicYear);
  const [timezone, setTimezone] = useState(state.meta.timezone || "Europe/Moscow");
  const [schoolDays, setSchoolDays] = useState(state.schoolDays);
  const [slots, setSlots] = useState<LessonSlot[]>(() => structuredClone(state.slots));
  const [error, setError] = useState("");
  const shifts = [...state.shifts].sort((a, b) => a.order - b.order);

  const patchSlot = (id: string, patch: Partial<LessonSlot>) =>
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const save = () => {
    if (!schoolName.trim()) {
      setError("Укажите название организации.");
      return;
    }
    const validTime = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (
      slots.some(
        (s) =>
          !validTime.test(s.start) ||
          !validTime.test(s.end) ||
          s.start >= s.end ||
          !Number.isInteger(s.position) ||
          s.position < 1,
      )
    ) {
      setError("Проверьте время и номер: окончание должно быть позже начала, номер — не меньше 1.");
      return;
    }
    for (const shift of shifts) {
      const group = slots.filter((s) => s.shiftId === shift.id);
      if (new Set(group.map((s) => s.position)).size !== group.length) {
        setError(`В смене «${shift.name}» номера уроков повторяются.`);
        return;
      }
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          if (group[i]!.start < group[j]!.end && group[j]!.start < group[i]!.end) {
            setError(`В смене «${shift.name}» время уроков пересекается.`);
            return;
          }
        }
      }
    }
    if (
      schoolDays < state.schoolDays &&
      state.lessons.some((l) => l.day >= schoolDays) &&
      !window.confirm("Уроки исключённого дня останутся в базе, но не будут видны. Продолжить?")
    ) {
      return;
    }
    const slotIds = new Set(slots.map((s) => s.id));
    const removed = state.lessons.filter((l) => !slotIds.has(l.slotId));
    if (
      removed.length &&
      !window.confirm(`Удаление строк удалит уроки во все дни: ${removed.length}. Продолжить?`)
    ) {
      return;
    }
    replaceState({
      ...state,
      meta: {
        schoolName: schoolName.trim(),
        academicYear: academicYear.trim(),
        timezone: timezone.trim() || "Europe/Moscow",
      },
      schoolDays,
      slots,
      lessons: state.lessons.filter((l) => slotIds.has(l.slotId)),
    });
    onClose();
  };

  return (
    <Modal
      title={t("settings.title")}
      subtitle="Настройте организацию, часовой пояс и время уроков. Изменения вступят в силу после сохранения."
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 px-4 py-2 dark:border-zinc-700"
          >
            {t("action.cancel")}
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white hover:bg-sky-800"
          >
            {t("action.save")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-sm font-medium">{t("settings.schoolName")}</span>
            <input
              className={inputClass}
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">{t("settings.academicYear")}</span>
            <input
              className={inputClass}
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">{t("settings.schoolDays")}</span>
            <select
              className={inputClass}
              value={schoolDays}
              onChange={(e) => setSchoolDays(Number(e.target.value))}
            >
              <option value={5}>5 (Пн–Пт)</option>
              <option value={6}>6 (Пн–Сб)</option>
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-sm font-medium">
              Часовой пояс (для ICS-подписки и интеграции с календарём)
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

        {shifts.map((shift) => {
          const group = slots
            .filter((s) => s.shiftId === shift.id)
            .sort((a, b) => a.position - b.position);
          return (
            <section key={shift.id}>
              <h3 className="mb-2 font-bold">{shift.name}</h3>
              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full min-w-[400px] text-left text-sm">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-800">
                      <th className="px-3 py-2">№</th>
                      <th className="px-3 py-2">Начало</th>
                      <th className="px-3 py-2">Конец</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((slot) => (
                      <tr key={slot.id} className="border-t border-zinc-100 dark:border-zinc-800">
                        <td className="px-3 py-2">
                          <input
                            aria-label={`Номер урока ${slot.position}`}
                            type="number"
                            min={1}
                            max={30}
                            className="w-16 rounded border border-zinc-300 bg-white p-2 dark:border-zinc-700 dark:bg-zinc-900"
                            value={slot.position}
                            onChange={(e) => patchSlot(slot.id, { position: Number(e.target.value) })}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            aria-label={`Начало урока ${slot.position}`}
                            type="time"
                            className="rounded border border-zinc-300 bg-white p-2 dark:border-zinc-700 dark:bg-zinc-900"
                            value={slot.start}
                            onChange={(e) => patchSlot(slot.id, { start: e.target.value })}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            aria-label={`Конец урока ${slot.position}`}
                            type="time"
                            className="rounded border border-zinc-300 bg-white p-2 dark:border-zinc-700 dark:bg-zinc-900"
                            value={slot.end}
                            onChange={(e) => patchSlot(slot.id, { end: e.target.value })}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            aria-label={`Удалить строку ${slot.position}`}
                            className="rounded p-2 text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                            onClick={() => setSlots((prev) => prev.filter((s) => s.id !== slot.id))}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="mt-2 inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                onClick={() => {
                  const last = group[group.length - 1];
                  const [h, m] = (last?.end ?? "07:35").split(":").map(Number);
                  const minutes = (h ?? 7) * 60 + (m ?? 35) + 10;
                  const fmt = (n: number) =>
                    `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
                  setSlots((prev) => [
                    ...prev,
                    {
                      id: makeId("slot"),
                      shiftId: shift.id,
                      position: Math.max(0, ...group.map((x) => x.position)) + 1,
                      start: fmt(minutes),
                      end: fmt(minutes + 45),
                    },
                  ]);
                }}
              >
                <Plus size={16} />
                {t("settings.addSlot")}
              </button>
            </section>
          );
        })}
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
};
