import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Building2,
  Check,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { makeId } from "../lib/ids.ts";
import type { Classroom, ClassGroup, Subject, Teacher } from "../types.ts";

export type DictionaryTab = "classGroup" | "teacher" | "classroom" | "subject";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900";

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
  const { state, dispatch } = useScheduleStore();
  const [tab, setTab] = useState<DictionaryTab>(initialTab);
  const [query, setQuery] = useState("");
  const [newClassShift, setNewClassShift] = useState(initialShiftId ?? state.shifts[0]?.id ?? "");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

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

  const tabs: Array<{ id: DictionaryTab; label: string; count: number; icon: React.ReactNode }> = [
    {
      id: "classGroup",
      label: t("dict.classes"),
      count: state.classGroups.length,
      icon: <GraduationCap size={15} />,
    },
    {
      id: "teacher",
      label: t("dict.teachers"),
      count: state.teachers.length,
      icon: <Users size={15} />,
    },
    {
      id: "classroom",
      label: t("dict.rooms"),
      count: state.classrooms.length,
      icon: <Building2 size={15} />,
    },
    {
      id: "subject",
      label: t("dict.subjects"),
      count: state.subjects.length,
      icon: <BookOpen size={15} />,
    },
  ];

  const confirmDelete = (kind: DictionaryTab, id: string) => {
    setConfirmId(null);
    if (kind === "classGroup") dispatch({ type: "classGroup/remove", id });
    if (kind === "teacher") dispatch({ type: "teacher/remove", id });
    if (kind === "classroom") dispatch({ type: "classroom/remove", id });
    if (kind === "subject") dispatch({ type: "subject/remove", id });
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
          <div className="flex w-full items-center gap-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
            <span className="flex-1">{t("dict.deleteConfirm", { name })}</span>
            <button
              type="button"
              onClick={() => confirmDelete(kind, id)}
              className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white"
            >
              {t("action.delete")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmId(null)}
              className="rounded border border-red-300 px-2.5 py-1"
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
        <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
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

          {tab === "classGroup" ? (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-3 sm:grid-cols-[200px_1fr] dark:border-zinc-700 dark:bg-zinc-800/40">
                <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Смена для новых классов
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
                    placeholder="Название класса или несколько через запятую (5А, 5Б, 9А, 10А)"
                    onAdd={(raw) => {
                      const shiftId = newClassShift;
                      let order = state.classGroups.length;
                      for (const name of raw
                        .split(/[,;\n]+/)
                        .map((x) => x.trim())
                        .filter(Boolean)) {
                        const group: ClassGroup = {
                          id: makeId("class"),
                          name,
                          shiftId,
                          order: order++,
                        };
                        dispatch({ type: "classGroup/add", classGroup: group });
                      }
                    }}
                  />
                </div>
              </div>

              <ul className="grid gap-2 sm:grid-cols-2">
                {state.classGroups
                  .slice()
                  .sort((a, b) => a.order - b.order)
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
                  .map((teacher) =>
                    renderRow(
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
                        </span>
                        {teacher.description ? (
                          <span className="text-zinc-400 dark:text-zinc-500">
                            {teacher.description}
                          </span>
                        ) : null}
                      </div>,
                    ),
                  )}
              </ul>
            </div>
          ) : null}

          {tab === "classroom" ? (
            <div className="flex flex-col gap-3">
              <AddRow
                standalone
                placeholder={t("dict.roomName")}
                onAdd={(raw) => {
                  for (const name of raw
                    .split(/[,;\n]+/)
                    .map((x) => x.trim())
                    .filter(Boolean)) {
                    const room: Classroom = { id: makeId("room"), name };
                    dispatch({ type: "classroom/add", classroom: room });
                  }
                }}
              />
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {state.classrooms
                  .filter((room) =>
                    `${room.name} ${room.floor ?? ""} ${room.role ?? ""} ${room.description ?? ""}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((room) =>
                    renderRow(
                      "classroom",
                      room.id,
                      `Каб. ${room.name}`,
                      room.floor || room.role || room.capacity || room.description ? (
                        <div className="flex flex-col gap-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <span>
                            {[
                              room.floor && `${room.floor} этаж`,
                              room.role,
                              room.capacity && `${room.capacity} мест`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {room.description ? (
                            <span className="text-zinc-400 dark:text-zinc-500">
                              {room.description}
                            </span>
                          ) : null}
                        </div>
                      ) : null,
                    ),
                  )}
              </ul>
            </div>
          ) : null}

          {tab === "subject" ? (
            <div className="flex flex-col gap-3">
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
              <ul className="grid gap-2 sm:grid-cols-2">
                {state.subjects
                  .filter((subject) =>
                    `${subject.name} ${subject.shortName}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((subject) =>
                    renderRow("subject", subject.id, `${subject.name} (${subject.shortName})`),
                  )}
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

/** Встроенное редактирование записи справочника (включая описание и параметры). */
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
  const [shiftId, setShiftId] = useState(classGroup?.shiftId ?? state.shifts[0]?.id ?? "");
  const [position, setPosition] = useState(teacher?.position ?? "");
  const [floor, setFloor] = useState(classroom?.floor ?? "");
  const [role, setRole] = useState(classroom?.role ?? "");
  const [capacity, setCapacity] = useState(
    classroom?.capacity !== undefined ? String(classroom.capacity) : "",
  );
  const [description, setDescription] = useState(
    classGroup?.description ?? teacher?.description ?? classroom?.description ?? "",
  );
  const [subjects, setSubjects] = useState<string[]>(teacher?.subjects ?? []);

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
          floor: floor.trim(),
          role: role.trim(),
          capacity: capNum !== undefined && Number.isFinite(capNum) && capNum >= 0 ? capNum : undefined,
          description: description.trim() || undefined,
        },
      });
    }
    if (kind === "subject") {
      dispatch({
        type: "subject/update",
        id,
        patch: { name: name.trim(), shortName: shortName.trim() || name.trim().slice(0, 6) },
      });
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
        <div className="grid gap-2 sm:grid-cols-3">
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
          <label className="text-xs font-medium sm:col-span-3">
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
        <div className="grid gap-2 sm:grid-cols-2">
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
            Описание / заметка
            <input
              className={inputClass}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Кл. руководитель, методический день…"
            />
          </label>
          <div className="flex flex-wrap gap-1 sm:col-span-2">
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
