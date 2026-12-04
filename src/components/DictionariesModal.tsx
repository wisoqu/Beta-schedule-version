import React, { useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  Check,
  Download,
  GraduationCap,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { makeId } from "../lib/ids.ts";
import { downloadTextFile } from "../lib/ics.ts";
import {
  CLASS_LETTERS,
  CLASS_PRESETS,
  compareNatural,
  generateClassNames,
  generateClassroomNames,
  getClassroomFloor,
  parseAndApplyDictionaries,
  serializeDictionaries,
  sortClassroomsNaturally,
  STANDARD_SUBJECT_PRESET,
} from "../lib/dictionaries.ts";
import type { Classroom, ClassGroup, Subject, Teacher } from "../types.ts";

export type DictionaryTab = "classGroup" | "teacher" | "classroom" | "subject";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

interface DictionariesProps {
  onClose?: () => void;
  initialShiftId?: string;
  initialTab?: DictionaryTab;
  inline?: boolean;
}

export const DictionariesModal: React.FC<DictionariesProps> = ({
  onClose,
  initialShiftId,
  initialTab = "classGroup",
  inline = false,
}) => {
  const { t, pushToast } = useUI();
  const { state, dispatch, replaceState } = useScheduleStore();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");

  const [tab, setTab] = useState<DictionaryTab>(initialTab);
  const [query, setQuery] = useState("");
  const [newClassShift, setNewClassShift] = useState(initialShiftId ?? state.shifts[0]?.id ?? "");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  // Генератор классов (1.1)
  const [showClassGen, setShowClassGen] = useState(false);
  const [genGradeFrom, setGenGradeFrom] = useState(5);
  const [genGradeTo, setGenGradeTo] = useState(11);
  const [genLetterFrom, setGenLetterFrom] = useState("А");
  const [genLetterTo, setGenLetterTo] = useState("Г");
  const [genShiftId, setGenShiftId] = useState(initialShiftId ?? state.shifts[0]?.id ?? "");

  // Генератор кабинетов (1.3)
  const [showRoomGen, setShowRoomGen] = useState(false);
  const [roomFrom, setRoomFrom] = useState(101);
  const [roomTo, setRoomTo] = useState(110);
  const [roomPrefix, setRoomPrefix] = useState("");
  const [roomSuffixesRaw, setRoomSuffixesRaw] = useState("");
  const [roomGenRole, setRoomGenRole] = useState("");

  // Сведения о школе (для inline-вкладки «Редактирование»)
  const [schoolName, setSchoolName] = useState(state.meta.schoolName);
  const [academicYear, setAcademicYear] = useState(state.meta.academicYear);
  const [schoolDesc, setSchoolDesc] = useState(state.meta.description ?? "");

  const usageCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lesson of state.lessons) {
      counts.set(lesson.classGroupId, (counts.get(lesson.classGroupId) ?? 0) + 1);
      counts.set(lesson.teacherId, (counts.get(lesson.teacherId) ?? 0) + 1);
      counts.set(lesson.classroomId, (counts.get(lesson.classroomId) ?? 0) + 1);
      counts.set(lesson.subjectId, (counts.get(lesson.subjectId) ?? 0) + 1);
    }
    return counts;
  }, [state.lessons]);

  const classPreview = useMemo(
    () => generateClassNames(genGradeFrom, genGradeTo, genLetterFrom, genLetterTo),
    [genGradeFrom, genGradeTo, genLetterFrom, genLetterTo],
  );

  const existingClassNamesSet = useMemo(
    () => new Set(state.classGroups.map((c) => c.name.trim().toLowerCase())),
    [state.classGroups],
  );

  const newClassPreview = useMemo(
    () => classPreview.filter((name) => !existingClassNamesSet.has(name.toLowerCase())),
    [classPreview, existingClassNamesSet],
  );

  const parsedRoomSuffixes = useMemo(() => {
    const trimmed = roomSuffixesRaw.trim();
    if (!trimmed) return [""];
    const parts = trimmed.split(",").map((x) => x.trim());
    return parts.length > 0 ? parts : [""];
  }, [roomSuffixesRaw]);

  const roomPreview = useMemo(
    () =>
      generateClassroomNames({
        from: roomFrom,
        to: roomTo,
        prefix: roomPrefix,
        suffixes: parsedRoomSuffixes,
      }),
    [roomFrom, roomTo, roomPrefix, parsedRoomSuffixes],
  );

  const existingRoomNamesSet = useMemo(
    () => new Set(state.classrooms.map((c) => c.name.trim().toLowerCase())),
    [state.classrooms],
  );

  const newRoomPreview = useMemo(
    () => roomPreview.filter((name) => !existingRoomNamesSet.has(name.toLowerCase())),
    [roomPreview, existingRoomNamesSet],
  );

  const sortedClassrooms = useMemo(
    () => sortClassroomsNaturally(state.classrooms),
    [state.classrooms],
  );

  const tabs: Array<{ id: DictionaryTab; label: string; count: number; icon: React.ReactNode }> = [
    {
      id: "classGroup",
      label: t("dict.classes"),
      count: state.classGroups.length,
      icon: <GraduationCap size={15} />,
    },
    {
      id: "subject",
      label: t("dict.subjects"),
      count: state.subjects.length,
      icon: <BookOpen size={15} />,
    },
    {
      id: "classroom",
      label: t("dict.rooms"),
      count: state.classrooms.length,
      icon: <Building2 size={15} />,
    },
    {
      id: "teacher",
      label: t("dict.teachers"),
      count: state.teachers.length,
      icon: <Users size={15} />,
    },
  ];

  const confirmDelete = (kind: DictionaryTab, id: string) => {
    setConfirmId(null);
    if (kind === "classGroup") dispatch({ type: "classGroup/remove", id });
    if (kind === "teacher") dispatch({ type: "teacher/remove", id });
    if (kind === "classroom") dispatch({ type: "classroom/remove", id });
    if (kind === "subject") dispatch({ type: "subject/remove", id });
  };

  const handleExportDictionaries = () => {
    const json = serializeDictionaries(state);
    downloadTextFile(
      `dictionaries-${(state.meta.schoolName || "school").replace(/\s+/g, "_")}.json`,
      json,
      "application/json",
    );
    pushToast("Справочники выгружены в JSON", "success");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseAndApplyDictionaries(state, text, importMode);
      if (!res.ok) {
        pushToast(res.error, "error");
        return;
      }
      replaceState(res.next);
      pushToast(res.summary, "success");
    } catch {
      pushToast("Не удалось прочитать файл справочников", "error");
    }
  };

  const handleLoadStandardSubjects = () => {
    const existingNames = new Set(state.subjects.map((s) => s.name.trim().toLowerCase()));
    let added = 0;
    for (const item of STANDARD_SUBJECT_PRESET) {
      if (existingNames.has(item.name.toLowerCase())) continue;
      dispatch({
        type: "subject/add",
        subject: {
          id: makeId("subject"),
          name: item.name,
          shortName: item.shortName,
        },
      });
      added += 1;
    }
    pushToast(
      added > 0
        ? `Добавлено стандартных предметов: ${added}`
        : "Все стандартные предметы уже есть в списке",
      added > 0 ? "success" : "info",
    );
  };

  const renderDeletePromptText = (kind: DictionaryTab, name: string, count: number) => {
    if (kind === "classGroup") {
      return count > 0
        ? `Удалить класс «${name}»? Пропадёт уроков в расписании: ${count}.`
        : `Удалить класс «${name}»? Уроков у этого класса пока нет (0).`;
    }
    return count > 0
      ? `Удалить «${name}»? Затронуто уроков (поле очистится): ${count}.`
      : `Удалить «${name}»?`;
  };

  const renderRow = (kind: DictionaryTab, id: string, name: string, extra?: React.ReactNode) => {
    const count = usageCount.get(id) ?? 0;
    const isEditing = editingId === id;
    return (
      <li
        key={id}
        className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="min-w-0 flex-1">
          {isEditing ? (
            <InlineEditor kind={kind} id={id} onDone={() => setEditingId(null)} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {name}
                </p>
                {count > 0 ? (
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                    {t("dict.usage", { count })}
                  </span>
                ) : null}
              </div>
              {extra ? <div className="mt-0.5">{extra}</div> : null}
            </>
          )}
        </div>
        {isEditing ? null : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setEditingId(id)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              aria-label={`${t("action.rename")}: ${name}`}
              title="Редактировать"
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              onClick={() => setConfirmId(id)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              aria-label={`${t("action.delete")}: ${name}`}
              title="Удалить"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {confirmId === id ? (
          <div className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-red-50 px-2.5 py-2 text-[12px] text-red-800 dark:bg-red-950/60 dark:text-red-200">
            <span className="flex-1 font-medium">{renderDeletePromptText(kind, name, count)}</span>
            <button
              type="button"
              onClick={() => confirmDelete(kind, id)}
              className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
            >
              Подтвердить удаление
            </button>
            <button
              type="button"
              onClick={() => setConfirmId(null)}
              className="rounded border border-red-300 bg-white px-2.5 py-1 text-red-800 dark:border-red-800 dark:bg-zinc-900 dark:text-red-200"
            >
              {t("action.cancel")}
            </button>
          </div>
        ) : null}
      </li>
    );
  };

  const innerContent = (
    <div className="flex flex-col gap-4">
      {inline ? (
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid flex-1 gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Образовательная организация
                <input
                  className={inputClass}
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Учебный год
                <input
                  className={inputClass}
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Описание / примечание в шапке печати
                <input
                  className={inputClass}
                  placeholder="Например: 5–11 классы, без начальной школы"
                  value={schoolDesc}
                  onChange={(e) => setSchoolDesc(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!schoolName.trim()) return;
                dispatch({
                  type: "meta/update",
                  patch: {
                    schoolName: schoolName.trim(),
                    academicYear: academicYear.trim(),
                    description: schoolDesc.trim() || undefined,
                  },
                });
                pushToast("Сведения о школе обновлены", "success");
              }}
              className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800"
            >
              Сохранить шапку
            </button>
          </div>
        </section>
      ) : null}

      <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
        {/* Вкладки справочников + Импорт/Экспорт JSON (1.4) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setQuery("");
                  setEditingId(null);
                  setConfirmId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  tab === item.id
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                }`}
              >
                {item.icon}
                {item.label}
                <span className="ml-1 rounded-md bg-black/10 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/15">
                  {item.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportFile}
            />
            <button
              type="button"
              onClick={handleExportDictionaries}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              title="Скачать классы, предметы, кабинеты и учителей в отдельный JSON"
            >
              <Download size={13} /> Экспорт справочников JSON
            </button>
            <div className="inline-flex items-center rounded-lg border border-zinc-300 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-800">
              <select
                aria-label="Режим импорта справочников"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as "merge" | "replace")}
                className="bg-transparent px-1.5 py-1 text-[11px] font-medium text-zinc-600 outline-none dark:text-zinc-300"
              >
                <option value="merge">Дополнить</option>
                <option value="replace">Заменить</option>
              </select>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800"
              >
                <Upload size={13} /> Импорт JSON
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-3 block text-sm font-medium">
            Поиск в списке
            <input
              className={`${inputClass} mt-1`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Введите номер кабинета, ФИО, класс или предмет…"
            />
          </label>

          {/* ==================== 1.1 КЛАССЫ ==================== */}
          {tab === "classGroup" ? (
            <div className="flex flex-col gap-3">
              {/* Одиночное добавление + кнопка открытия генератора */}
              <div className="grid gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-3 sm:grid-cols-[190px_1fr_auto] dark:border-zinc-700 dark:bg-zinc-800/40">
                <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Смена класса
                  <select
                    className={`${inputClass} mt-1`}
                    value={newClassShift}
                    onChange={(e) => setNewClassShift(e.target.value)}
                  >
                    {state.shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="self-end">
                  <AddRow
                    standalone
                    placeholder="Название класса (например 5А или через запятую: 5А, 5Б)"
                    onAdd={(raw) => {
                      const shiftId = newClassShift;
                      let order =
                        state.classGroups.reduce((m, c) => Math.max(m, c.order), -1) + 1;
                      let created = 0;
                      for (const name of raw
                        .split(/[,;\n]+/)
                        .map((x) => x.trim())
                        .filter(Boolean)) {
                        if (existingClassNamesSet.has(name.toLowerCase())) continue;
                        const group: ClassGroup = {
                          id: makeId("class"),
                          name,
                          shiftId,
                          order: order++,
                        };
                        dispatch({ type: "classGroup/add", classGroup: group });
                        created += 1;
                      }
                      if (created > 0) pushToast(`Добавлено классов: ${created}`, "success");
                    }}
                  />
                </div>
                <div className="self-end">
                  <button
                    type="button"
                    onClick={() => setShowClassGen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                      showClassGen
                        ? "border-sky-600 bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                        : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    <Wand2 size={14} /> Генератор параллелей
                  </button>
                </div>
              </div>

              {/* Генератор «параллели N..M × литеры А..Д» + пресеты + предпросмотр */}
              {showClassGen ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 dark:border-sky-900/70 dark:bg-sky-950/30">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-sky-900 dark:text-sky-200">
                      Генератор параллелей и литер
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-zinc-500">Пресеты:</span>
                      {CLASS_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setGenGradeFrom(preset.gradeFrom);
                            setGenGradeTo(preset.gradeTo);
                            setGenLetterFrom(preset.letterFrom);
                            setGenLetterTo(preset.letterTo);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-zinc-900 dark:text-sky-300"
                        >
                          <Sparkles size={10} /> {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-5">
                    <label className="text-xs font-medium">
                      Параллель от
                      <select
                        aria-label="Параллель от"
                        className={`${inputClass} mt-1`}
                        value={genGradeFrom}
                        onChange={(e) => setGenGradeFrom(Number(e.target.value))}
                      >
                        {[5, 6, 7, 8, 9, 10, 11].map((g) => (
                          <option key={g} value={g}>
                            {g} класс
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium">
                      Параллель до
                      <select
                        aria-label="Параллель до"
                        className={`${inputClass} mt-1`}
                        value={genGradeTo}
                        onChange={(e) => setGenGradeTo(Number(e.target.value))}
                      >
                        {[5, 6, 7, 8, 9, 10, 11].map((g) => (
                          <option key={g} value={g}>
                            {g} класс
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium">
                      Литера от
                      <select
                        aria-label="Литера от"
                        className={`${inputClass} mt-1`}
                        value={genLetterFrom}
                        onChange={(e) => setGenLetterFrom(e.target.value)}
                      >
                        {CLASS_LETTERS.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium">
                      Литера до
                      <select
                        aria-label="Литера до"
                        className={`${inputClass} mt-1`}
                        value={genLetterTo}
                        onChange={(e) => setGenLetterTo(e.target.value)}
                      >
                        {CLASS_LETTERS.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium">
                      Смена
                      <select
                        aria-label="Смена генерируемых классов"
                        className={`${inputClass} mt-1`}
                        value={genShiftId}
                        onChange={(e) => setGenShiftId(e.target.value)}
                      >
                        {state.shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Предпросмотр */}
                  <div className="mt-3 rounded-lg border border-sky-200/80 bg-white/90 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-500">
                      <span>
                        Предпросмотр ({newClassPreview.length} новых из {classPreview.length}):
                      </span>
                      {classPreview.length !== newClassPreview.length ? (
                        <span>
                          Уже существуют и будут пропущены:{" "}
                          {classPreview.length - newClassPreview.length}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                      {classPreview.map((name) => {
                        const exists = existingClassNamesSet.has(name.toLowerCase());
                        return (
                          <span
                            key={name}
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                              exists
                                ? "bg-zinc-100 text-zinc-400 line-through dark:bg-zinc-800"
                                : "bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-200"
                            }`}
                          >
                            {name}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-2.5 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={newClassPreview.length === 0}
                      onClick={() => {
                        let order =
                          state.classGroups.reduce((m, c) => Math.max(m, c.order), -1) + 1;
                        for (const name of newClassPreview) {
                          dispatch({
                            type: "classGroup/add",
                            classGroup: {
                              id: makeId("class"),
                              name,
                              shiftId: genShiftId,
                              order: order++,
                            },
                          });
                        }
                        pushToast(`Создано классов: ${newClassPreview.length}`, "success");
                      }}
                      className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-40"
                    >
                      Создать классы ({newClassPreview.length})
                    </button>
                  </div>
                </div>
              ) : null}

              <ul className="grid gap-2 sm:grid-cols-2">
                {state.classGroups
                  .slice()
                  .sort((a, b) => compareNatural(a.name, b.name) || a.order - b.order)
                  .filter((group) =>
                    `${group.name} ${group.description ?? ""}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((group) =>
                    renderRow(
                      "classGroup",
                      group.id,
                      group.name,
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                          {state.shifts.find((s) => s.id === group.shiftId)?.name ?? ""}
                        </span>
                        {group.description ? (
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {group.description}
                          </span>
                        ) : null}
                      </div>,
                    ),
                  )}
              </ul>
            </div>
          ) : null}

          {/* ==================== 1.2 ПРЕДМЕТЫ ==================== */}
          {tab === "subject" ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-800/40">
                <div className="min-w-[240px] flex-1">
                  <AddRow
                    standalone
                    placeholder={t("dict.subjectName")}
                    onAdd={(name) => {
                      const subject: Subject = {
                        id: makeId("subject"),
                        name,
                        shortName: name.slice(0, 6),
                      };
                      dispatch({ type: "subject/add", subject });
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleLoadStandardSubjects}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-50 dark:border-sky-800 dark:bg-zinc-900 dark:text-sky-300"
                >
                  <Sparkles size={13} /> Дополнить стандартным пресетом ФГОС (5–11)
                </button>
              </div>

              <ul className="grid gap-2 sm:grid-cols-2">
                {state.subjects
                  .filter((subject) =>
                    `${subject.name} ${subject.shortName}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((subject) => {
                    const defTeacher = subject.defaultTeacherId
                      ? state.teachers.find((x) => x.id === subject.defaultTeacherId)
                      : undefined;
                    return renderRow(
                      "subject",
                      subject.id,
                      `${subject.name} (${subject.shortName})`,
                      defTeacher ? (
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Учитель по умолчанию: {defTeacher.fullName}
                        </span>
                      ) : (
                        <span className="text-[11px] text-zinc-400">
                          Учитель по умолчанию не задан
                        </span>
                      ),
                    );
                  })}
              </ul>
            </div>
          ) : null}

          {/* ==================== 1.3 КАБИНЕТЫ ==================== */}
          {tab === "classroom" ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-800/40">
                <div className="min-w-[240px] flex-1">
                  <AddRow
                    standalone
                    placeholder="Номер кабинета (например 209А или через запятую: 2, 10, 105)"
                    onAdd={(raw) => {
                      let created = 0;
                      for (const name of raw
                        .split(/[,;\n]+/)
                        .map((x) => x.trim())
                        .filter(Boolean)) {
                        if (existingRoomNamesSet.has(name.toLowerCase())) continue;
                        const room: Classroom = {
                          id: makeId("room"),
                          name,
                          floor: getClassroomFloor({ name, floor: undefined }) || undefined,
                        };
                        dispatch({ type: "classroom/add", classroom: room });
                        created += 1;
                      }
                      if (created > 0) pushToast(`Добавлено кабинетов: ${created}`, "success");
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowRoomGen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    showRoomGen
                      ? "border-sky-600 bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                      : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  }`}
                >
                  <Wand2 size={14} /> Генератор кабинетов «с … по …»
                </button>
              </div>

              {showRoomGen ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 dark:border-sky-900/70 dark:bg-sky-950/30">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-sky-900 dark:text-sky-200">
                      Генератор диапазона кабинетов
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "101–115", from: 101, to: 115 },
                        { label: "201–215", from: 201, to: 215 },
                        { label: "301–315", from: 301, to: 315 },
                        { label: "401–412", from: 401, to: 412 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setRoomFrom(p.from);
                            setRoomTo(p.to);
                            setRoomPrefix("");
                            setRoomSuffixesRaw("");
                          }}
                          className="rounded-md border border-sky-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-zinc-900 dark:text-sky-300"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-5">
                    <label className="text-xs font-medium">
                      Номер с
                      <input
                        type="number"
                        aria-label="Номер кабинета с"
                        className={`${inputClass} mt-1`}
                        value={roomFrom}
                        onChange={(e) => setRoomFrom(Number(e.target.value))}
                      />
                    </label>
                    <label className="text-xs font-medium">
                      Номер по
                      <input
                        type="number"
                        aria-label="Номер кабинета по"
                        className={`${inputClass} mt-1`}
                        value={roomTo}
                        onChange={(e) => setRoomTo(Number(e.target.value))}
                      />
                    </label>
                    <label className="text-xs font-medium">
                      Префикс (необяз.)
                      <input
                        className={`${inputClass} mt-1`}
                        placeholder="Например: А-"
                        value={roomPrefix}
                        onChange={(e) => setRoomPrefix(e.target.value)}
                      />
                    </label>
                    <label className="text-xs font-medium">
                      Суффиксы (через запятую)
                      <input
                        className={`${inputClass} mt-1`}
                        placeholder="Например: А или ,А"
                        value={roomSuffixesRaw}
                        onChange={(e) => setRoomSuffixesRaw(e.target.value)}
                      />
                    </label>
                    <label className="text-xs font-medium">
                      Назначение (необяз.)
                      <input
                        className={`${inputClass} mt-1`}
                        placeholder="Например: Лаборатория"
                        value={roomGenRole}
                        onChange={(e) => setRoomGenRole(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="mt-3 rounded-lg border border-sky-200/80 bg-white/90 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/80">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-500">
                      <span>
                        Предпросмотр в естественной сортировке ({newRoomPreview.length} новых):
                      </span>
                    </div>
                    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                      {roomPreview.map((name) => {
                        const exists = existingRoomNamesSet.has(name.toLowerCase());
                        return (
                          <span
                            key={name}
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                              exists
                                ? "bg-zinc-100 text-zinc-400 line-through dark:bg-zinc-800"
                                : "bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-200"
                            }`}
                          >
                            {name}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      disabled={newRoomPreview.length === 0}
                      onClick={() => {
                        for (const name of newRoomPreview) {
                          dispatch({
                            type: "classroom/add",
                            classroom: {
                              id: makeId("room"),
                              name,
                              floor: getClassroomFloor({ name, floor: undefined }) || undefined,
                              role: roomGenRole.trim() || undefined,
                            },
                          });
                        }
                        pushToast(`Добавлено кабинетов: ${newRoomPreview.length}`, "success");
                      }}
                      className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-40"
                    >
                      Создать кабинеты ({newRoomPreview.length})
                    </button>
                  </div>
                </div>
              ) : null}

              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {sortedClassrooms
                  .filter((room) =>
                    `${room.name} ${room.floor ?? ""} ${room.role ?? ""} ${room.description ?? ""}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((room) => {
                    const owners = state.teachers
                      .filter((x) => x.defaultClassroomId === room.id)
                      .map((x) => x.fullName);
                    const floor = getClassroomFloor(room);
                    return renderRow(
                      "classroom",
                      room.id,
                      `Каб. ${room.name}`,
                      <div className="flex flex-col gap-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span>
                          {[
                            floor && `${floor} этаж`,
                            room.role,
                            room.capacity && `${room.capacity} мест`,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Общий кабинет"}
                        </span>
                        {owners.length > 0 ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Закреплён: {owners.join(", ")}
                          </span>
                        ) : null}
                        {room.description ? (
                          <span className="text-zinc-400 dark:text-zinc-500">
                            {room.description}
                          </span>
                        ) : null}
                      </div>,
                    );
                  })}
              </ul>
            </div>
          ) : null}

          {/* ==================== УЧИТЕЛЯ ==================== */}
          {tab === "teacher" ? (
            <div className="flex flex-col gap-3">
              <AddRow
                standalone
                placeholder="ФИО педагогов через запятую (например: Иванова А.П., Смирнов К.С.)"
                onAdd={(name) => {
                  for (const fullName of name
                    .split(/[,;\n]+/)
                    .map((x) => x.trim())
                    .filter(Boolean)) {
                    const teacher: Teacher = { id: makeId("teacher"), fullName, subjects: [] };
                    dispatch({ type: "teacher/add", teacher });
                  }
                }}
              />
              <ul className="flex flex-col gap-2">
                {state.teachers
                  .filter((teacher) =>
                    `${teacher.fullName} ${teacher.position ?? ""} ${teacher.description ?? ""}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((teacher) => {
                    const homeRoom = teacher.defaultClassroomId
                      ? state.classrooms.find((r) => r.id === teacher.defaultClassroomId)
                      : undefined;
                    return renderRow(
                      "teacher",
                      teacher.id,
                      teacher.fullName,
                      <div className="flex flex-col gap-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span>
                          {teacher.position ? `${teacher.position} · ` : ""}
                          {teacher.subjects
                            .map((id) => state.subjects.find((s) => s.id === id)?.shortName ?? "")
                            .filter(Boolean)
                            .join(", ") || "предметы не отмечены"}
                          {homeRoom ? ` · основной каб. ${homeRoom.name}` : ""}
                        </span>
                        {teacher.description ? (
                          <span className="text-zinc-400 dark:text-zinc-500">
                            {teacher.description}
                          </span>
                        ) : null}
                      </div>,
                    );
                  })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (inline) {
    return (
      <div className="screen-only h-full overflow-y-auto p-4 lg:p-6">
        <div className="mx-auto max-w-6xl">{innerContent}</div>
      </div>
    );
  }

  return (
    <Modal
      title={t("dict.title")}
      subtitle={t("dict.subjectHint")}
      onClose={onClose ?? (() => {})}
      width="max-w-4xl"
    >
      {innerContent}
    </Modal>
  );
};

/** Поле быстрого добавления записи в справочник. */
const AddRow: React.FC<{
  placeholder: string;
  onAdd: (value: string) => void;
  standalone?: boolean;
}> = ({ placeholder, onAdd, standalone }) => {
  const { t } = useUI();
  const [value, setValue] = useState("");
  const content = (
    <div className="flex items-center gap-2">
      <input
        className={inputClass}
        value={value}
        placeholder={placeholder}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && value.trim()) {
            onAdd(value.trim());
            setValue("");
          }
        }}
      />
      <button
        type="button"
        disabled={!value.trim()}
        onClick={() => {
          if (!value.trim()) return;
          onAdd(value.trim());
          setValue("");
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-zinc-700 disabled:opacity-40 dark:bg-white dark:text-zinc-900"
      >
        <Plus size={14} />
        {t("action.add")}
      </button>
    </div>
  );

  if (standalone) return content;
  return (
    <li className="rounded-lg border border-dashed border-zinc-300 px-2.5 py-2 dark:border-zinc-700">
      {content}
    </li>
  );
};

/** Встроенное редактирование записи справочника (включая учителя по умолчанию и основной кабинет). */
const InlineEditor: React.FC<{ kind: DictionaryTab; id: string; onDone: () => void }> = ({
  kind,
  id,
  onDone,
}) => {
  const { t } = useUI();
  const { state, dispatch } = useScheduleStore();

  const classGroup = state.classGroups.find((c) => c.id === id);
  const teacher = state.teachers.find((x) => x.id === id);
  const classroom = state.classrooms.find((c) => c.id === id);
  const subject = state.subjects.find((s) => s.id === id);

  const [name, setName] = useState(
    classGroup?.name ?? teacher?.fullName ?? classroom?.name ?? subject?.name ?? "",
  );
  const [shortName, setShortName] = useState(subject?.shortName ?? "");
  const [defaultTeacherId, setDefaultTeacherId] = useState(subject?.defaultTeacherId ?? "");
  const [shiftId, setShiftId] = useState(classGroup?.shiftId ?? state.shifts[0]?.id ?? "");
  const [position, setPosition] = useState(teacher?.position ?? "");
  const [defaultClassroomId, setDefaultClassroomId] = useState(teacher?.defaultClassroomId ?? "");
  const [floor, setFloor] = useState(classroom?.floor ?? "");
  const [role, setRole] = useState(classroom?.role ?? "");
  const [capacity, setCapacity] = useState(
    classroom?.capacity !== undefined ? String(classroom.capacity) : "",
  );
  const [description, setDescription] = useState(
    classGroup?.description ?? teacher?.description ?? classroom?.description ?? "",
  );
  const [subjects, setSubjects] = useState<string[]>(teacher?.subjects ?? []);

  const sortedRooms = useMemo(
    () => sortClassroomsNaturally(state.classrooms),
    [state.classrooms],
  );

  // Кто сейчас закреплён за этим кабинетом (при редактировании кабинета)
  const currentAssignedTeacher = useMemo(
    () => state.teachers.find((x) => x.defaultClassroomId === id)?.id ?? "",
    [state.teachers, id],
  );
  const [roomOwnerTeacherId, setRoomOwnerTeacherId] = useState(currentAssignedTeacher);

  const save = () => {
    if (!name.trim()) return;
    if (kind === "classGroup") {
      if (
        classGroup &&
        shiftId !== classGroup.shiftId &&
        state.lessons.some((l) => l.classGroupId === id)
      ) {
        window.alert(
          "Сначала удалите или перенесите уроки этого класса: у другой смены другое время занятий.",
        );
        return;
      }
      dispatch({
        type: "classGroup/update",
        id,
        patch: { name: name.trim(), shiftId, description: description.trim() || undefined },
      });
    }
    if (kind === "teacher") {
      dispatch({
        type: "teacher/update",
        id,
        patch: {
          fullName: name.trim(),
          subjects,
          position: position.trim(),
          description: description.trim() || undefined,
          defaultClassroomId: defaultClassroomId || undefined,
        },
      });
    }
    if (kind === "classroom") {
      const capNum = capacity.trim() ? Number.parseInt(capacity.trim(), 10) : undefined;
      dispatch({
        type: "classroom/update",
        id,
        patch: {
          name: name.trim(),
          floor: floor.trim() || getClassroomFloor({ name: name.trim(), floor: undefined }) || undefined,
          role: role.trim(),
          capacity: capNum !== undefined && Number.isFinite(capNum) && capNum >= 0 ? capNum : undefined,
          description: description.trim() || undefined,
        },
      });
      // Если изменили закреплённого за кабинетом учителя прямо из карточки кабинета:
      if (roomOwnerTeacherId !== currentAssignedTeacher) {
        if (currentAssignedTeacher) {
          dispatch({
            type: "teacher/update",
            id: currentAssignedTeacher,
            patch: { defaultClassroomId: undefined },
          });
        }
        if (roomOwnerTeacherId) {
          dispatch({
            type: "teacher/update",
            id: roomOwnerTeacherId,
            patch: { defaultClassroomId: id },
          });
        }
      }
    }
    if (kind === "subject") {
      const chosenTeacherId = defaultTeacherId || undefined;
      dispatch({
        type: "subject/update",
        id,
        patch: {
          name: name.trim(),
          shortName: shortName.trim() || name.trim().slice(0, 6),
          defaultTeacherId: chosenTeacherId,
        },
      });
      // Гарантируем, что предмет также отмечен в профиле учителя по умолчанию
      if (chosenTeacherId) {
        const tObj = state.teachers.find((x) => x.id === chosenTeacherId);
        if (tObj && !tObj.subjects.includes(id)) {
          dispatch({
            type: "teacher/update",
            id: chosenTeacherId,
            patch: { subjects: [...tObj.subjects, id] },
          });
        }
      }
    }
    onDone();
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1.5">
        <input
          autoFocus
          className={inputClass}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
            if (event.key === "Escape") onDone();
          }}
        />
        {kind === "subject" ? (
          <input
            className={`${inputClass} w-28`}
            value={shortName}
            placeholder={t("dict.shortName")}
            onChange={(event) => setShortName(event.target.value)}
          />
        ) : null}
        <button
          type="button"
          onClick={save}
          className="rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-white dark:bg-white dark:text-zinc-900"
          aria-label={t("action.save")}
        >
          Сохранить
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-zinc-300 px-2.5 dark:border-zinc-700"
          aria-label={t("action.cancel")}
        >
          <X size={15} />
        </button>
      </div>

      {kind === "subject" ? (
        <label className="text-xs font-medium">
          Учитель по умолчанию (подставится сам при выборе предмета)
          <select
            aria-label="Учитель по умолчанию"
            className={`${inputClass} mt-1`}
            value={defaultTeacherId}
            onChange={(e) => setDefaultTeacherId(e.target.value)}
          >
            <option value="">Не назначен</option>
            {state.teachers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.fullName}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {kind === "classGroup" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium">
            Смена
            <select
              className={inputClass}
              value={shiftId}
              onChange={(event) => setShiftId(event.target.value)}
            >
              {state.shifts.map((shift) => (
                <option key={shift.id} value={shift.id}>
                  {shift.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Описание / профиль класса
            <input
              className={inputClass}
              value={description}
              placeholder="Например: Технологический профиль"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
      ) : null}

      {kind === "classroom" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium">
            Этаж
            <input className={inputClass} value={floor} onChange={(e) => setFloor(e.target.value)} />
          </label>
          <label className="text-xs font-medium">
            Назначение кабинета
            <input
              className={inputClass}
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Например: Физика"
            />
          </label>
          <label className="text-xs font-medium">
            Вместимость (мест)
            <input
              type="number"
              min={0}
              className={inputClass}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="30"
            />
          </label>
          <label className="text-xs font-medium">
            Закрепить как основной за учителем
            <select
              aria-label="Закрепить кабинет за учителем"
              className={inputClass}
              value={roomOwnerTeacherId}
              onChange={(e) => setRoomOwnerTeacherId(e.target.value)}
            >
              <option value="">Не закреплён</option>
              {state.teachers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium sm:col-span-2">
            Описание / оборудование кабинета
            <input
              className={inputClass}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Интерактивная панель, лаборантская…"
            />
          </label>
        </div>
      ) : null}

      {kind === "teacher" ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs font-medium">
            Должность
            <input
              className={inputClass}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder="Например: Учитель математики"
            />
          </label>
          <label className="text-xs font-medium">
            Основной кабинет учителя
            <select
              aria-label="Основной кабинет учителя"
              className={inputClass}
              value={defaultClassroomId}
              onChange={(e) => setDefaultClassroomId(e.target.value)}
            >
              <option value="">Не закреплён</option>
              {sortedRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.role ? ` · ${r.role}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Описание / заметка
            <input
              className={inputClass}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Кл. руководитель, методический день…"
            />
          </label>
          <div className="flex flex-wrap gap-1 sm:col-span-3">
            {state.subjects.map((item) => {
              const active = subjects.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setSubjects((prev) =>
                      prev.includes(item.id)
                        ? prev.filter((value) => value !== item.id)
                        : [...prev, item.id],
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                      : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                  }`}
                >
                  {active ? <Check size={11} /> : null}
                  {item.shortName}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
};
