import React, { useMemo, useState } from "react";
import { CalendarClock, Check, Copy, Plus, Sparkles, Trash2 } from "lucide-react";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { useUI } from "../store/ui.tsx";
import { ensureTemplates } from "../lib/templates.ts";
import { makeId } from "../lib/ids.ts";
import type { BellTemplate, LessonSlot } from "../types.ts";

const DAY_NAMES = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

const inputClass =
  "rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/25 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

function fmtMinutes(total: number): string {
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export const TemplatesView: React.FC<{ onGoToSchedule: (day?: number) => void }> = ({
  onGoToSchedule,
}) => {
  const { state, dispatch } = useScheduleStore();
  const { pushToast } = useUI();

  const templates = useMemo(() => ensureTemplates(state), [state]);
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id ?? "tpl_standard");
  const activeTemplate = templates.find((t) => t.id === selectedId) ?? templates[0];

  const [copyFromDay, setCopyFromDay] = useState(0);
  const [copyToDay, setCopyToDay] = useState(1);
  const [copyShiftId, setCopyShiftId] = useState<string>("");

  const days = Math.max(5, Math.min(6, state.schoolDays));
  const shifts = useMemo(
    () => [...state.shifts].sort((a, b) => a.order - b.order),
    [state.shifts],
  );

  const updateActiveTemplate = (patch: Partial<BellTemplate>) => {
    if (!activeTemplate) return;
    const updated: BellTemplate = { ...activeTemplate, ...patch };
    dispatch({ type: "template/upsert", template: updated });
  };

  const patchSlot = (shiftId: string, position: number, patch: Partial<LessonSlot>) => {
    if (!activeTemplate) return;
    const nextSlots = activeTemplate.slots.map((s) =>
      s.shiftId === shiftId && s.position === position ? { ...s, ...patch } : s,
    );
    updateActiveTemplate({ slots: nextSlots });
  };

  const autofillShift = (shiftId: string, startStr: string, durationMin: number, breakMin: number) => {
    if (!activeTemplate) return;
    const [h0, m0] = startStr.split(":").map(Number);
    let cursor = (h0 ?? 8) * 60 + (m0 ?? 30);
    const group = activeTemplate.slots
      .filter((s) => s.shiftId === shiftId)
      .sort((a, b) => a.position - b.position);
    const updatedByPos = new Map<number, { start: string; end: string }>();
    for (const s of group) {
      updatedByPos.set(s.position, {
        start: fmtMinutes(cursor),
        end: fmtMinutes(cursor + durationMin),
      });
      cursor += durationMin + breakMin;
    }
    const nextSlots = activeTemplate.slots.map((s) => {
      if (s.shiftId !== shiftId) return s;
      const t = updatedByPos.get(s.position);
      return t ? { ...s, start: t.start, end: t.end } : s;
    });
    updateActiveTemplate({ slots: nextSlots });
    pushToast(`Сетка звонков пересчитана (${durationMin} мин урок / ${breakMin} мин перемена)`, "success");
  };

  const handleCreateTemplate = () => {
    const base = activeTemplate ?? templates[0];
    const newTpl: BellTemplate = {
      id: makeId("tpl"),
      name: `Новый шаблон ${templates.length + 1}`,
      description: "Собственный режим звонков на выбранные дни недели",
      slots: structuredClone(base ? base.slots : state.slots),
    };
    dispatch({ type: "template/upsert", template: newTpl });
    setSelectedId(newTpl.id);
    pushToast("Шаблон звонков создан", "success");
  };

  const handleDeleteTemplate = (id: string) => {
    if (templates.length <= 1) {
      pushToast("Должен остаться хотя бы один шаблон звонков", "error");
      return;
    }
    const target = templates.find((t) => t.id === id);
    if (!window.confirm(`Удалить шаблон «${target?.name ?? ""}»?`)) return;
    dispatch({ type: "template/remove", id });
    setSelectedId(templates.find((t) => t.id !== id)?.id ?? "");
    pushToast("Шаблон удалён", "info");
  };

  const handleCopyDay = () => {
    if (copyFromDay === copyToDay) {
      pushToast("Выберите разные дни недели для копирования", "error");
      return;
    }
    const toLessonsCount = state.lessons.filter(
      (l) =>
        l.day === copyToDay &&
        (!copyShiftId ||
          state.classGroups.find((c) => c.id === l.classGroupId)?.shiftId === copyShiftId),
    ).length;
    if (
      toLessonsCount > 0 &&
      !window.confirm(
        `В дне «${DAY_NAMES[copyToDay]}» уже есть уроки (${toLessonsCount}). Заменить их копией «${DAY_NAMES[copyFromDay]}»?`,
      )
    ) {
      return;
    }
    dispatch({
      type: "day/copyLessons",
      fromDay: copyFromDay,
      toDay: copyToDay,
      shiftId: copyShiftId || undefined,
    });
    pushToast(
      `Расписание скопировано: ${DAY_SHORT[copyFromDay]} → ${DAY_SHORT[copyToDay]}`,
      "success",
    );
  };

  return (
    <div className="screen-only h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        {/* Поясняющая плашка про смены и среднее/старшее звено */}
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                <CalendarClock size={20} className="text-sky-600" />
                Шаблоны дней недели и звонков (1 и 2 смена · 5–11 классы)
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Настройте шаблоны звонков для разных дней недели (обычный день, понедельник с классным часом, сокращённый день) без учёта начальной школы. При проверке накладок учитываются реальные часы звонков выбранного дня на стыке первой и второй смены.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Учебная неделя:
                <select
                  className={inputClass}
                  value={state.schoolDays}
                  onChange={(e) =>
                    dispatch({ type: "schoolDays/update", days: Number(e.target.value) })
                  }
                >
                  <option value={5}>5 дней (Пн–Пт)</option>
                  <option value={6}>6 дней (Пн–Сб)</option>
                </select>
              </label>
            </div>
          </div>

          {/* Назначение шаблона на каждый день недели */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: days }).map((_, d) => {
              const assignedId = state.dayTemplates?.[String(d)] || templates[0]?.id || "";
              const dayLessons = state.lessons.filter((l) => l.day === d).length;
              return (
                <div
                  key={d}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-800/50"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {DAY_NAMES[d]}
                    </span>
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                      {dayLessons} ур.
                    </span>
                  </div>
                  <select
                    aria-label={`Шаблон звонков: ${DAY_NAMES[d]}`}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    value={assignedId}
                    onChange={(e) => {
                      dispatch({ type: "template/assignDay", day: d, templateId: e.target.value });
                      pushToast(`На ${DAY_NAMES[d]} назначен шаблон звонков`, "info");
                    }}
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onGoToSchedule(d)}
                    className="text-left text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-400"
                  >
                    Открыть сетку дня →
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Редактор шаблонов звонков + Быстрое копирование уроков между днями */}
        <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
          {/* Список шаблонов и копирование дня */}
          <div className="flex flex-col gap-4">
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">Набор шаблонов</h3>
                <button
                  type="button"
                  onClick={handleCreateTemplate}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  <Plus size={13} /> Новый
                </button>
              </div>
              <ul className="flex flex-col gap-1.5">
                {templates.map((tpl) => {
                  const isSelected = tpl.id === activeTemplate?.id;
                  const usedDays = Array.from({ length: days })
                    .map((_, d) =>
                      (state.dayTemplates?.[String(d)] || templates[0]?.id) === tpl.id
                        ? DAY_SHORT[d]
                        : null,
                    )
                    .filter(Boolean)
                    .join(", ");
                  return (
                    <li key={tpl.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(tpl.id)}
                        className={`flex w-full flex-col items-start rounded-xl border px-3 py-2 text-left transition ${
                          isSelected
                            ? "border-sky-500 bg-sky-50/80 dark:border-sky-500 dark:bg-sky-950/40"
                            : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/60"
                        }`}
                      >
                        <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                          {tpl.name}
                        </span>
                        <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {usedDays ? `Дни: ${usedDays}` : "Не назначен ни на один день"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Копирование сетки уроков с одного дня на другой */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <Copy size={15} className="text-sky-600" />
                Шаблон уроков из другого дня
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Скопируйте готовую расстановку уроков одного дня недели в другой, чтобы не заполнять похожие дни вручную.
              </p>
              <div className="mt-3 grid gap-2 text-xs">
                <label className="grid gap-1 font-medium">
                  Взять за основу день:
                  <select
                    className={inputClass}
                    value={copyFromDay}
                    onChange={(e) => setCopyFromDay(Number(e.target.value))}
                  >
                    {Array.from({ length: days }).map((_, d) => (
                      <option key={d} value={d}>
                        {DAY_NAMES[d]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 font-medium">
                  Заполнить день:
                  <select
                    className={inputClass}
                    value={copyToDay}
                    onChange={(e) => setCopyToDay(Number(e.target.value))}
                  >
                    {Array.from({ length: days }).map((_, d) => (
                      <option key={d} value={d}>
                        {DAY_NAMES[d]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 font-medium">
                  Смена:
                  <select
                    className={inputClass}
                    value={copyShiftId}
                    onChange={(e) => setCopyShiftId(e.target.value)}
                  >
                    <option value="">Обе смены (1 и 2)</option>
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        Только {s.name.toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleCopyDay}
                  className="mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900"
                >
                  <Copy size={13} /> Скопировать уроки дня
                </button>
              </div>
            </section>
          </div>

          {/* Правая колонка: детальная настройка выбранного шаблона по сменам */}
          {activeTemplate ? (
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs lg:p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
                <div className="grid flex-1 gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Название шаблона
                    <input
                      className={inputClass}
                      value={activeTemplate.name}
                      onChange={(e) => updateActiveTemplate({ name: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Описание / примечание к режиму дня
                    <input
                      className={inputClass}
                      value={activeTemplate.description ?? ""}
                      placeholder="Например: Уроки по 40 минут, методический четверг"
                      onChange={(e) => updateActiveTemplate({ description: e.target.value })}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      dispatch({ type: "template/applyAsBase", templateId: activeTemplate.id });
                      for (let d = 0; d < 6; d += 1) {
                        dispatch({
                          type: "template/assignDay",
                          day: d,
                          templateId: activeTemplate.id,
                        });
                      }
                      pushToast("Шаблон применён ко всем дням недели как базовый", "success");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                  >
                    <Check size={14} /> Сделать основным на всю неделю
                  </button>
                  {templates.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(activeTemplate.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      <Trash2 size={13} /> Удалить
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                {shifts.map((shift, sIdx) => {
                  const group = activeTemplate.slots
                    .filter((s) => s.shiftId === shift.id)
                    .sort((a, b) => a.position - b.position);
                  const shiftClasses = state.classGroups
                    .filter((c) => c.shiftId === shift.id)
                    .sort((a, b) => a.order - b.order)
                    .map((c) => c.name);

                  return (
                    <div
                      key={shift.id}
                      className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800"
                    >
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                            {shift.name}
                          </h4>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Классы смены:{" "}
                            {shiftClasses.length > 0 ? shiftClasses.join(", ") : "ещё не добавлены"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              autofillShift(shift.id, sIdx === 0 ? "08:30" : "13:15", 45, 10)
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
                          >
                            <Sparkles size={11} /> по 45 мин
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              autofillShift(shift.id, sIdx === 0 ? "08:30" : "12:30", 40, 10)
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
                          >
                            <Sparkles size={11} /> по 40 мин
                          </button>
                        </div>
                      </div>

                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                            <th className="w-10 py-1.5">№</th>
                            <th className="py-1.5">Начало</th>
                            <th className="py-1.5">Конец</th>
                            <th className="py-1.5">Пометка слота</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.map((slot) => (
                            <tr
                              key={`${slot.shiftId}-${slot.position}`}
                              className="border-b border-zinc-100 last:border-b-0 dark:border-zinc-800/70"
                            >
                              <td className="py-1.5 font-mono font-bold text-zinc-700 dark:text-zinc-300">
                                {slot.position}
                              </td>
                              <td className="py-1.5 pr-1.5">
                                <input
                                  type="time"
                                  aria-label={`${shift.name}: начало ${slot.position} урока`}
                                  className="rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                  value={slot.start}
                                  onChange={(e) =>
                                    patchSlot(shift.id, slot.position, { start: e.target.value })
                                  }
                                />
                              </td>
                              <td className="py-1.5 pr-1.5">
                                <input
                                  type="time"
                                  aria-label={`${shift.name}: конец ${slot.position} урока`}
                                  className="rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                  value={slot.end}
                                  onChange={(e) =>
                                    patchSlot(shift.id, slot.position, { end: e.target.value })
                                  }
                                />
                              </td>
                              <td className="py-1.5">
                                <input
                                  type="text"
                                  placeholder="Обычный урок"
                                  className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                  value={slot.label ?? ""}
                                  onChange={(e) =>
                                    patchSlot(shift.id, slot.position, {
                                      label: e.target.value || undefined,
                                    })
                                  }
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
