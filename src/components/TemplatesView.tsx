import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckSquare,
  Copy,
  GripVertical,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { useUI } from "../store/ui.tsx";
import { ensureTemplates } from "../lib/templates.ts";
import { makeId } from "../lib/ids.ts";
import { parseTime } from "../lib/time.ts";
import {
  ALL_DAYS,
  defaultShiftBellConfig,
  extractClassGrade,
  formatTimeMaskInput,
  getActiveDays,
  getTemplateColorStyle,
  normalizeTimeMaskOnBlur,
  recalculateShiftSlots,
  resetSingleSlotToGlobal,
  TEMPLATE_COLOR_PALETTE,
  updateSlotWithCascade,
  validateBellSchedule,
} from "../lib/bells.ts";
import type { BellTemplate, LessonSlot, ShiftBellConfig } from "../types.ts";

const inputClass =
  "rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/25 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

/**
 * Компактная визуальная полоска уроков и перемен для карточки шаблона / дня недели (Этап 4).
 */
const MiniTimelineBar: React.FC<{ slots: LessonSlot[]; color?: string }> = ({ slots, color }) => {
  const style = getTemplateColorStyle(color);
  const sorted = [...slots].sort((a, b) => a.position - b.position);
  if (sorted.length === 0) return null;

  const segments: Array<{ kind: "lesson" | "break"; duration: number; label: string }> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const sl = sorted[i]!;
    const dur = Math.max(15, parseTime(sl.end) - parseTime(sl.start));
    segments.push({ kind: "lesson", duration: dur, label: `${sl.position} ур. (${sl.start}–${sl.end})` });
    const next = sorted[i + 1];
    if (next) {
      const brk = Math.max(4, parseTime(next.start) - parseTime(sl.end));
      segments.push({ kind: "break", duration: brk, label: `Перемена ${brk} мин` });
    }
  }
  const total = segments.reduce((acc, x) => acc + x.duration, 0) || 1;

  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-zinc-800"
      aria-label="Шкала уроков и перемен"
    >
      {segments.map((seg, idx) => (
        <span
          key={idx}
          title={seg.label}
          style={{ width: `${(seg.duration / total) * 100}%` }}
          className={seg.kind === "lesson" ? style.barLesson : style.barBreak}
        />
      ))}
    </div>
  );
};

export const TemplatesView: React.FC<{ onGoToSchedule: (day?: number) => void }> = ({
  onGoToSchedule,
}) => {
  const { state, dispatch } = useScheduleStore();
  const { pushToast } = useUI();

  const templates = useMemo(() => ensureTemplates(state), [state]);
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id ?? "tpl_standard");
  const activeTemplate = templates.find((t) => t.id === selectedId) ?? templates[0];

  const activeDays = useMemo(() => getActiveDays(state), [state]);
  const [checkedDays, setCheckedDays] = useState<number[]>([]);
  const [draggedTplId, setDraggedTplId] = useState<string | null>(null);
  const [dropHoverDay, setDropHoverDay] = useState<number | null>(null);
  const [cascadeShift, setCascadeShift] = useState(true);
  const [showHierarchy, setShowHierarchy] = useState(false);

  const [copyFromDay, setCopyFromDay] = useState(activeDays[0] ?? 0);
  const [copyToDay, setCopyToDay] = useState(activeDays[1] ?? 1);
  const [copyShiftId, setCopyShiftId] = useState<string>("");

  const shifts = useMemo(
    () => [...state.shifts].sort((a, b) => a.order - b.order),
    [state.shifts],
  );

  const grades = useMemo(() => {
    const set = new Set<string>();
    for (const c of state.classGroups) {
      const g = extractClassGrade(c.name);
      if (g) set.add(g);
    }
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [state.classGroups]);

  const validationIssues = useMemo(
    () => (activeTemplate ? validateBellSchedule(activeTemplate.slots, shifts) : []),
    [activeTemplate, shifts],
  );
  const errors = validationIssues.filter((i) => i.severity === "error");
  const warnings = validationIssues.filter((i) => i.severity === "warning");

  const updateActiveTemplate = (patch: Partial<BellTemplate>) => {
    if (!activeTemplate) return;
    const updated: BellTemplate = { ...activeTemplate, ...patch };
    dispatch({ type: "template/upsert", template: updated });
  };

  const getShiftConfigForActive = (shiftId: string, shiftIndex: number): ShiftBellConfig => {
    const existing = activeTemplate?.shiftConfigs?.[shiftId];
    if (existing) return existing;
    const shSlots = (activeTemplate?.slots ?? state.slots).filter((s) => s.shiftId === shiftId);
    return defaultShiftBellConfig(shiftIndex, shSlots);
  };

  const updateTemplateShiftConfig = (
    shiftId: string,
    shiftIndex: number,
    patch: Partial<ShiftBellConfig>,
    forceResetManual = false,
  ) => {
    if (!activeTemplate) return;
    const prevCfg = getShiftConfigForActive(shiftId, shiftIndex);
    const nextCfg: ShiftBellConfig = { ...prevCfg, ...patch };
    const otherSlots = activeTemplate.slots.filter((s) => s.shiftId !== shiftId);
    const rebuilt = recalculateShiftSlots({
      shiftId,
      config: nextCfg,
      existingSlots: activeTemplate.slots.filter((s) => s.shiftId === shiftId),
      preserveSlotIds: state.slots.filter((s) => s.shiftId === shiftId),
      forceResetManual,
    });
    updateActiveTemplate({
      shiftConfigs: { ...(activeTemplate.shiftConfigs ?? {}), [shiftId]: nextCfg },
      slots: [...otherSlots, ...rebuilt],
    });
  };

  const handleCreateTemplate = () => {
    const base = activeTemplate ?? templates[0];
    const paletteKeys = Object.keys(TEMPLATE_COLOR_PALETTE);
    const color = paletteKeys[templates.length % paletteKeys.length] ?? "emerald";
    const newTpl: BellTemplate = {
      id: makeId("tpl"),
      name: `Новый шаблон ${templates.length + 1}`,
      color,
      description: "Собственный режим звонков на выбранные дни недели",
      shiftConfigs: base?.shiftConfigs ? structuredClone(base.shiftConfigs) : undefined,
      slots: structuredClone(base ? base.slots : state.slots),
    };
    dispatch({ type: "template/upsert", template: newTpl });
    setSelectedId(newTpl.id);
    pushToast("Шаблон звонков создан", "success");
  };

  const handleDuplicateTemplate = (source: BellTemplate) => {
    const copyTpl: BellTemplate = {
      ...structuredClone(source),
      id: makeId("tpl"),
      name: `${source.name} (копия)`,
    };
    dispatch({ type: "template/upsert", template: copyTpl });
    setSelectedId(copyTpl.id);
    pushToast(`Создана копия «${copyTpl.name}»`, "success");
  };

  const handleDeleteTemplate = (id: string) => {
    if (templates.length <= 1) {
      pushToast("Должен остаться хотя бы один шаблон звонков", "error");
      return;
    }
    const target = templates.find((t) => t.id === id);
    const fallback = templates.find((t) => t.id !== id);
    const usedInDays = activeDays.filter(
      (d) => (state.dayTemplates?.[String(d)] || templates[0]?.id) === id,
    );
    const confirmMsg =
      usedInDays.length > 0
        ? `Шаблон «${target?.name ?? ""}» используется в расписании (${usedInDays
            .map((d) => ALL_DAYS[d]?.short)
            .join(", ")}). При удалении эти дни автоматически перейдут на «${
            fallback?.name ?? "основной"
          }». Удалить шаблон?`
        : `Удалить шаблон «${target?.name ?? ""}»?`;
    if (!window.confirm(confirmMsg)) return;
    dispatch({ type: "template/remove", id });
    setSelectedId(fallback?.id ?? "");
    pushToast("Шаблон удалён", "info");
  };

  const toggleCheckedDay = (dayIdx: number) => {
    setCheckedDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx],
    );
  };

  const applyActiveToCheckedDays = () => {
    if (!activeTemplate || checkedDays.length === 0) return;
    dispatch({
      type: "template/assignDays",
      days: checkedDays,
      templateId: activeTemplate.id,
    });
    pushToast(
      `Шаблон «${activeTemplate.name}» применён к выбранным дням (${checkedDays
        .map((d) => ALL_DAYS[d]?.short)
        .join(", ")})`,
      "success",
    );
    setCheckedDays([]);
  };

  const handleCopyDay = () => {
    if (copyFromDay === copyToDay) {
      pushToast("Выберите разные дни недели для копирования", "error");
      return;
    }
    const toName = ALL_DAYS[copyToDay]?.full ?? "";
    const fromName = ALL_DAYS[copyFromDay]?.full ?? "";
    const toLessonsCount = state.lessons.filter(
      (l) =>
        l.day === copyToDay &&
        (!copyShiftId ||
          state.classGroups.find((c) => c.id === l.classGroupId)?.shiftId === copyShiftId),
    ).length;
    if (
      toLessonsCount > 0 &&
      !window.confirm(
        `В дне «${toName}» уже есть уроки (${toLessonsCount}). Заменить их копией «${fromName}»?`,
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
      `Расписание скопировано: ${ALL_DAYS[copyFromDay]?.short} → ${ALL_DAYS[copyToDay]?.short}`,
      "success",
    );
  };

  return (
    <div className="screen-only h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        {/* Верхняя панель: Визуальная полоска недели (Этап 4) + мультивыбор + легенда цветов */}
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                <CalendarClock size={20} className="text-sky-600" />
                Шаблоны дней недели и звонков (1 и 2 смена · 5–11 классы)
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Перетащите шаблон на день недели, выберите из списка или отметьте сразу несколько дней галочками и нажмите «Применить к выбранным дням».
              </p>
            </div>

            {/* Переключение учебной недели прямо отсюда */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Режим недели:
                <select
                  className={`${inputClass} min-w-[160px]`}
                  value={
                    activeDays.length === 5 && activeDays.every((d, i) => d === i)
                      ? "5"
                      : activeDays.length === 6 && activeDays.every((d, i) => d === i)
                        ? "6"
                        : activeDays.length === 7
                          ? "7"
                          : "custom"
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "5" || v === "6" || v === "7") {
                      dispatch({ type: "schoolDays/update", days: Number(v) });
                    }
                  }}
                >
                  <option value="5">5 дней (Пн–Пт)</option>
                  <option value="6">6 дней (Пн–Сб)</option>
                  <option value="7">7 дней (Пн–Вс)</option>
                  {!(
                    (activeDays.length === 5 && activeDays.every((d, i) => d === i)) ||
                    (activeDays.length === 6 && activeDays.every((d, i) => d === i)) ||
                    activeDays.length === 7
                  ) ? (
                    <option value="custom">Свой набор ({activeDays.length} дн.)</option>
                  ) : null}
                </select>
              </label>
            </div>
          </div>

          {/* Мультивыбор дней */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/60">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                Выбрано дней: {checkedDays.length}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCheckedDays(
                    checkedDays.length === activeDays.length ? [] : [...activeDays],
                  )
                }
                className="rounded-md border border-zinc-300 bg-white px-2 py-0.5 font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {checkedDays.length === activeDays.length ? "Снять выделение" : "Отметить все дни"}
              </button>
              {activeTemplate && checkedDays.length > 0 ? (
                <button
                  type="button"
                  onClick={applyActiveToCheckedDays}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1 font-bold text-white hover:bg-sky-800"
                >
                  <CheckSquare size={13} /> Применить «{activeTemplate.name}» к выбранным дням
                </button>
              ) : null}
            </div>

            {/* Цветовая легенда шаблонов */}
            <div className="flex flex-wrap items-center gap-2" aria-label="Легенда шаблонов">
              {templates.map((tpl) => {
                const st = getTemplateColorStyle(tpl.color);
                return (
                  <span
                    key={tpl.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                    {tpl.name}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Визуальная полоска недели (карточки Пн..Вс с цветным индикатором, полным именем шаблона и мини-таймлайном) */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {activeDays.map((d) => {
              const dayInfo = ALL_DAYS[d] ?? ALL_DAYS[0];
              const assignedId = state.dayTemplates?.[String(d)] || templates[0]?.id || "";
              const assignedTpl = templates.find((t) => t.id === assignedId) ?? templates[0];
              const colorStyle = getTemplateColorStyle(assignedTpl?.color);
              const dayLessons = state.lessons.filter((l) => l.day === d).length;
              const firstShiftId = shifts[0]?.id ?? "first";
              const previewSlots = (assignedTpl?.slots ?? state.slots).filter(
                (s) => s.shiftId === firstShiftId,
              );
              const isDropTarget = dropHoverDay === d;
              const isChecked = checkedDays.includes(d);

              return (
                <div
                  key={d}
                  data-week-day-card={d}
                  onDragOver={(e) => {
                    if (!draggedTplId) return;
                    e.preventDefault();
                    setDropHoverDay(d);
                  }}
                  onDragLeave={() => setDropHoverDay((curr) => (curr === d ? null : curr))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const tplId = e.dataTransfer.getData("text/plain") || draggedTplId;
                    setDropHoverDay(null);
                    setDraggedTplId(null);
                    if (tplId && templates.some((t) => t.id === tplId)) {
                      dispatch({ type: "template/assignDay", day: d, templateId: tplId });
                      const tplName = templates.find((t) => t.id === tplId)?.name ?? "";
                      pushToast(`${dayInfo.full}: назначен шаблон «${tplName}»`, "success");
                    }
                  }}
                  className={`flex flex-col justify-between gap-2.5 rounded-xl border-2 p-3 transition ${
                    isDropTarget
                      ? "border-sky-500 bg-sky-50/90 ring-2 ring-sky-400/50 dark:bg-sky-950/50"
                      : isChecked
                        ? `${colorStyle.border} bg-sky-50/40 dark:bg-sky-950/25`
                        : "border-zinc-200 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleCheckedDay(d)}
                        aria-label={`Выбрать ${dayInfo.full}`}
                        className="h-3.5 w-3.5 accent-sky-700"
                      />
                      <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                        {dayInfo.full}
                      </span>
                    </label>
                    <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                      {dayLessons} ур.
                    </span>
                  </div>

                  {/* Полное необрезанное отображение активного цветного бейджа + удобный широкий select */}
                  {assignedTpl ? (
                    <div
                      className={`rounded-lg border px-2 py-1 text-[11px] font-bold leading-snug break-words ${colorStyle.badge}`}
                    >
                      {assignedTpl.name}
                    </div>
                  ) : null}

                  <MiniTimelineBar slots={previewSlots} color={assignedTpl?.color} />

                  <select
                    aria-label={`Шаблон звонков: ${dayInfo.full}`}
                    title={assignedTpl?.name}
                    className="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    value={assignedId}
                    onChange={(e) => {
                      dispatch({ type: "template/assignDay", day: d, templateId: e.target.value });
                      pushToast(`На ${dayInfo.full} назначен шаблон звонков`, "info");
                    }}
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-zinc-500 dark:text-zinc-400">
                      {previewSlots[0]?.start ?? "08:30"}–{previewSlots[previewSlots.length - 1]?.end ?? "14:00"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onGoToSchedule(d)}
                      className="font-semibold text-sky-700 hover:underline dark:text-sky-400"
                    >
                      К сетке →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Опциональные переопределения шаблонов для параллели или отдельного класса (Этап 2.2 приоритет) */}
          <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setShowHierarchy((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 hover:underline dark:text-sky-400"
            >
              <Layers size={14} />
              {showHierarchy
                ? "Скрыть индивидуальные шаблоны параллелей и классов"
                : "Индивидуальные шаблоны по параллелям и классам (приоритет над шаблоном дня)"}
            </button>
            {showHierarchy ? (
              <div className="mt-3 grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs md:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-800/40">
                <div>
                  <p className="mb-2 font-bold text-zinc-800 dark:text-zinc-200">
                    Переопределение по параллелям (5–11):
                  </p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {grades.map((g) => (
                      <label
                        key={g}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <span className="font-bold">{g}-е классы</span>
                        <select
                          aria-label={`Шаблон для ${g} параллели`}
                          className="max-w-[170px] rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-800"
                          value={state.gradeTemplates?.[g] ?? ""}
                          onChange={(e) =>
                            dispatch({
                              type: "template/assignGrade",
                              grade: g,
                              templateId: e.target.value,
                            })
                          }
                        >
                          <option value="">По шаблону дня</option>
                          {templates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 font-bold text-zinc-800 dark:text-zinc-200">
                    Точечное переопределение отдельного класса:
                  </p>
                  <div className="grid max-h-44 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {state.classGroups
                      .slice()
                      .sort((a, b) => a.order - b.order)
                      .map((cg) => (
                        <label
                          key={cg.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
                        >
                          <span className="font-bold">{cg.name}</span>
                          <select
                            aria-label={`Шаблон для класса ${cg.name}`}
                            className="max-w-[160px] rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-800"
                            value={state.classTemplates?.[cg.id] ?? ""}
                            onChange={(e) =>
                              dispatch({
                                type: "template/assignClass",
                                classGroupId: cg.id,
                                templateId: e.target.value,
                              })
                            }
                          >
                            <option value="">По параллели / дню</option>
                            {templates.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* Основная двухколоночная область: Список шаблонов (слева) + Редактор и превью шаблона (справа) */}
        <div className="grid gap-5 lg:grid-cols-[310px_1fr]">
          {/* Левая колонка: список перетаскиваемых шаблонов + быстрое копирование дня */}
          <div className="flex flex-col gap-4">
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold">Набор шаблонов</h3>
                  <p className="text-[11px] text-zinc-500">Можно перетащить на день выше</p>
                </div>
                <button
                  type="button"
                  onClick={handleCreateTemplate}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  <Plus size={13} /> Новый
                </button>
              </div>

              <ul className="flex flex-col gap-2">
                {templates.map((tpl) => {
                  const isSelected = tpl.id === activeTemplate?.id;
                  const style = getTemplateColorStyle(tpl.color);
                  const usedDays = activeDays
                    .map((d) =>
                      (state.dayTemplates?.[String(d)] || templates[0]?.id) === tpl.id
                        ? ALL_DAYS[d]?.short
                        : null,
                    )
                    .filter(Boolean)
                    .join(", ");
                  const firstShiftSlots = tpl.slots
                    .filter((s) => s.shiftId === (shifts[0]?.id ?? "first"))
                    .sort((a, b) => a.position - b.position);

                  return (
                    <li
                      key={tpl.id}
                      draggable
                      onDragStart={(e) => {
                        setDraggedTplId(tpl.id);
                        e.dataTransfer.setData("text/plain", tpl.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onDragEnd={() => {
                        setDraggedTplId(null);
                        setDropHoverDay(null);
                      }}
                      className={`rounded-xl border transition ${
                        isSelected
                          ? "border-sky-500 bg-sky-50/80 shadow-xs dark:border-sky-500 dark:bg-sky-950/40"
                          : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <div className="flex items-start gap-2 p-2.5">
                        <span
                          className="mt-0.5 cursor-grab text-zinc-400 active:cursor-grabbing"
                          title="Перетащите на карточку дня недели"
                        >
                          <GripVertical size={14} />
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedId(tpl.id)}
                          className="flex min-w-0 flex-1 flex-col items-start text-left"
                        >
                          <span className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                            <span className="break-words">{tpl.name}</span>
                          </span>
                          <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            {usedDays ? `Дни: ${usedDays}` : "Не назначен на дни"} ·{" "}
                            {firstShiftSlots.length} ур. ({firstShiftSlots[0]?.start ?? "08:30"}–
                            {firstShiftSlots[firstShiftSlots.length - 1]?.end ?? "14:00"})
                          </span>
                          <div className="mt-1.5 w-full">
                            <MiniTimelineBar slots={firstShiftSlots} color={tpl.color} />
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateTemplate(tpl)}
                          title={`Создать копию «${tpl.name}»`}
                          aria-label={`Создать копию ${tpl.name}`}
                          className="rounded-md p-1 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Копирование сетки уроков с одного дня на другой */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <Copy size={15} className="text-sky-600" />
                Копирование расписания дня
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Перенесите готовую сетку уроков одного дня в другой (для одной или обеих смен).
              </p>
              <div className="mt-3 grid gap-2 text-xs">
                <label className="grid gap-1 font-medium">
                  Взять за основу день:
                  <select
                    className={inputClass}
                    value={copyFromDay}
                    onChange={(e) => setCopyFromDay(Number(e.target.value))}
                  >
                    {activeDays.map((d) => (
                      <option key={d} value={d}>
                        {ALL_DAYS[d]?.full}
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
                    {activeDays.map((d) => (
                      <option key={d} value={d}>
                        {ALL_DAYS[d]?.full}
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

          {/* Правая колонка: Редактор выбранного шаблона звонков */}
          {activeTemplate ? (
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs lg:p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
                <div className="grid flex-1 gap-2.5 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Название шаблона (редактируется на месте)
                    <input
                      className={inputClass}
                      value={activeTemplate.name}
                      onChange={(e) => updateActiveTemplate({ name: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Описание / примечание
                    <input
                      className={inputClass}
                      value={activeTemplate.description ?? ""}
                      placeholder="Например: Уроки по 40 минут, методический четверг"
                      onChange={(e) => updateActiveTemplate({ description: e.target.value })}
                    />
                  </label>

                  {/* Палитра цветов шаблона */}
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                      Цвет метки шаблона:
                    </span>
                    {Object.entries(TEMPLATE_COLOR_PALETTE).map(([key, item]) => {
                      const active = (activeTemplate.color ?? "sky") === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => updateActiveTemplate({ color: key })}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition ${
                            active
                              ? `${item.badge} ring-2 ring-offset-1 dark:ring-offset-zinc-900`
                              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                          }`}
                        >
                          <span className={`h-2.5 w-2.5 rounded-full ${item.dot}`} />
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDuplicateTemplate(activeTemplate)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <Copy size={13} /> Создать копию
                  </button>
                  <button
                    type="button"
                    disabled={errors.length > 0}
                    onClick={() => {
                      dispatch({ type: "template/applyAsBase", templateId: activeTemplate.id });
                      dispatch({
                        type: "template/assignDays",
                        days: activeDays,
                        templateId: activeTemplate.id,
                      });
                      pushToast("Шаблон применён ко всем учебным дням как базовый", "success");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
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

              {/* Живая валидация ошибок и предупреждений стыка смен */}
              {errors.length > 0 ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-bold">Ошибки в сетке звонков шаблона:</p>
                    <ul className="mt-0.5 list-disc pl-4">
                      {errors.map((e, i) => (
                        <li key={i}>{e.message}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}

              {warnings.length > 0 ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
                  <div>
                    {warnings.map((w, i) => (
                      <p key={i}>{w.message}</p>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Переключатель каскадного сдвига уроков */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/60">
                <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                  Редактирование звонков и перемен (ввод времени в формате ЧЧ:ММ):
                </span>
                <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-sky-800 dark:text-sky-300">
                  <input
                    type="checkbox"
                    checked={cascadeShift}
                    onChange={(e) => setCascadeShift(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-700"
                  />
                  Сдвигать следующие уроки автоматически
                </label>
              </div>

              {/* Смены внутри шаблона: параметры смены (число уроков, старт, длительность, перемены) + строки слотов */}
              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                {shifts.map((shift, sIdx) => {
                  const cfg = getShiftConfigForActive(shift.id, sIdx);
                  const group = activeTemplate.slots
                    .filter((s) => s.shiftId === shift.id)
                    .sort((a, b) => a.position - b.position);
                  const shiftClasses = state.classGroups
                    .filter((c) => c.shiftId === shift.id)
                    .sort((a, b) => a.order - b.order)
                    .map((c) => c.name);
                  const manualCount = group.filter((s) => s.manual).length;

                  return (
                    <div
                      key={shift.id}
                      className="flex flex-col rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800"
                    >
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                            {shift.name}
                          </h4>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Классы: {shiftClasses.length > 0 ? shiftClasses.join(", ") : "нет"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateTemplateShiftConfig(
                                shift.id,
                                sIdx,
                                {
                                  startTime: sIdx === 0 ? "08:30" : "13:15",
                                  lessonDuration: 45,
                                  breakDuration: 10,
                                },
                                true,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
                          >
                            <Sparkles size={11} /> 45 мин
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateTemplateShiftConfig(
                                shift.id,
                                sIdx,
                                {
                                  startTime: sIdx === 0 ? "08:30" : "12:30",
                                  lessonDuration: 40,
                                  breakDuration: 10,
                                },
                                true,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
                          >
                            <Sparkles size={11} /> 40 мин
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateTemplateShiftConfig(
                                shift.id,
                                sIdx,
                                {
                                  startTime: sIdx === 0 ? "08:30" : "12:00",
                                  lessonDuration: 35,
                                  breakDuration: 10,
                                },
                                true,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
                          >
                            <Sparkles size={11} /> 35 мин
                          </button>
                        </div>
                      </div>

                      {/* Параметры генерации слотов смены (с изменением количества уроков в шаблоне!) */}
                      <div className="mb-3 grid grid-cols-4 gap-1.5 rounded-lg bg-zinc-50 p-2 text-[11px] dark:bg-zinc-800/50">
                        <label className="grid gap-0.5 font-semibold">
                          1-й урок
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="08:30"
                            aria-label={`${shift.name}: начало 1-го урока по формуле`}
                            value={cfg.startTime}
                            onChange={(e) => {
                              const masked = formatTimeMaskInput(e.target.value);
                              if (/^([01]\d|2[0-3]):[0-5]\d$/.test(masked)) {
                                updateTemplateShiftConfig(shift.id, sIdx, { startTime: masked });
                              } else {
                                updateActiveTemplate({
                                  shiftConfigs: {
                                    ...(activeTemplate.shiftConfigs ?? {}),
                                    [shift.id]: { ...cfg, startTime: masked },
                                  },
                                });
                              }
                            }}
                            onBlur={(e) => {
                              const norm = normalizeTimeMaskOnBlur(
                                e.target.value,
                                sIdx === 0 ? "08:30" : "13:15",
                              );
                              updateTemplateShiftConfig(shift.id, sIdx, { startTime: norm });
                            }}
                            className="w-full rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </label>
                        <label className="grid gap-0.5 font-semibold">
                          Урок, мин
                          <input
                            type="number"
                            min={15}
                            max={120}
                            value={cfg.lessonDuration}
                            onChange={(e) =>
                              updateTemplateShiftConfig(shift.id, sIdx, {
                                lessonDuration: Math.max(15, Math.min(120, Number(e.target.value) || 45)),
                              })
                            }
                            className="w-full rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </label>
                        <label className="grid gap-0.5 font-semibold">
                          Перем., мин
                          <input
                            type="number"
                            min={0}
                            max={90}
                            value={cfg.breakDuration}
                            onChange={(e) =>
                              updateTemplateShiftConfig(shift.id, sIdx, {
                                breakDuration: Math.max(0, Math.min(90, Number(e.target.value) || 10)),
                              })
                            }
                            className="w-full rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </label>
                        <label className="grid gap-0.5 font-semibold">
                          Кол-во ур.
                          <input
                            type="number"
                            min={1}
                            max={16}
                            aria-label={`${shift.name}: количество уроков в шаблоне`}
                            value={group.length}
                            onChange={(e) =>
                              updateTemplateShiftConfig(shift.id, sIdx, {
                                lessonsCount: Math.max(1, Math.min(16, Number(e.target.value) || 6)),
                              })
                            }
                            className="w-full rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </label>
                      </div>

                      {manualCount > 0 ? (
                        <div className="mb-2 flex items-center justify-between rounded-lg bg-amber-50/80 px-2.5 py-1 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                          <span>Ручных правок в смене: {manualCount}</span>
                          <button
                            type="button"
                            onClick={() => updateTemplateShiftConfig(shift.id, sIdx, {}, true)}
                            className="inline-flex items-center gap-1 font-bold underline"
                          >
                            <RotateCcw size={11} /> Сбросить все к формуле
                          </button>
                        </div>
                      ) : null}

                      {/* Мини-превью таймлайна этой смены */}
                      <div className="mb-2.5">
                        <MiniTimelineBar slots={group} color={activeTemplate.color} />
                      </div>

                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                            <th className="w-7 py-1.5">№</th>
                            <th className="py-1.5">Начало</th>
                            <th className="py-1.5">Конец</th>
                            <th className="py-1.5">Пер.</th>
                            <th className="py-1.5">Пометка / статус</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.map((slot, idx) => {
                            const nextSlot = group[idx + 1];
                            const brkMin = nextSlot
                              ? Math.max(0, parseTime(nextSlot.start) - parseTime(slot.end))
                              : null;

                            return (
                              <tr
                                key={`${slot.shiftId}-${slot.position}`}
                                className="border-b border-zinc-100 last:border-b-0 dark:border-zinc-800/70"
                              >
                                <td className="py-1.5 font-mono font-bold text-zinc-700 dark:text-zinc-300">
                                  {slot.position}
                                </td>
                                <td className="py-1.5 pr-1">
                                  <input
                                    type="time"
                                    aria-label={`${shift.name}: начало ${slot.position} урока`}
                                    className="rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                    value={slot.start}
                                    onChange={(e) =>
                                      updateActiveTemplate({
                                        slots: updateSlotWithCascade({
                                          slots: activeTemplate.slots,
                                          shiftId: shift.id,
                                          position: slot.position,
                                          patch: { start: e.target.value },
                                          cascade: cascadeShift,
                                        }),
                                      })
                                    }
                                  />
                                </td>
                                <td className="py-1.5 pr-1">
                                  <input
                                    type="time"
                                    aria-label={`${shift.name}: конец ${slot.position} урока`}
                                    className="rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                    value={slot.end}
                                    onChange={(e) =>
                                      updateActiveTemplate({
                                        slots: updateSlotWithCascade({
                                          slots: activeTemplate.slots,
                                          shiftId: shift.id,
                                          position: slot.position,
                                          patch: { end: e.target.value },
                                          cascade: cascadeShift,
                                        }),
                                      })
                                    }
                                  />
                                </td>
                                <td className="py-1.5 pr-1 font-mono text-[11px]">
                                  {brkMin !== null ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={90}
                                      title="Длительность перемены после урока (мин)"
                                      aria-label={`${shift.name}: перемена после ${slot.position} урока`}
                                      value={brkMin}
                                      onChange={(e) =>
                                        updateActiveTemplate({
                                          slots: updateSlotWithCascade({
                                            slots: activeTemplate.slots,
                                            shiftId: shift.id,
                                            position: slot.position,
                                            patch: {
                                              manualBreakAfter: Math.max(
                                                0,
                                                Math.min(90, Number(e.target.value) || 0),
                                              ),
                                            },
                                            cascade: true,
                                          }),
                                        })
                                      }
                                      className="w-12 rounded border border-zinc-200 bg-white px-1 py-0.5 text-center font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                                    />
                                  ) : (
                                    <span className="text-zinc-400">—</span>
                                  )}
                                </td>
                                <td className="py-1.5">
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      placeholder="Обычный урок"
                                      className="min-w-0 flex-1 rounded border border-zinc-200 bg-white px-1.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                                      value={slot.label ?? ""}
                                      onChange={(e) =>
                                        updateActiveTemplate({
                                          slots: updateSlotWithCascade({
                                            slots: activeTemplate.slots,
                                            shiftId: shift.id,
                                            position: slot.position,
                                            patch: { label: e.target.value },
                                            cascade: false,
                                          }),
                                        })
                                      }
                                    />
                                    {slot.manual ? (
                                      <button
                                        type="button"
                                        title="Изменено вручную — нажмите, чтобы вернуть к формуле"
                                        onClick={() =>
                                          updateActiveTemplate({
                                            slots: resetSingleSlotToGlobal({
                                              shiftId: shift.id,
                                              position: slot.position,
                                              config: cfg,
                                              slots: activeTemplate.slots,
                                            }),
                                          })
                                        }
                                        className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200 dark:bg-amber-950/70 dark:text-amber-200"
                                      >
                                        ручн. ↺
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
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
