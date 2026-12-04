import React, { useMemo, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Modal } from "./Modal.tsx";
import { useUI } from "../store/ui.tsx";
import { useScheduleStore } from "../store/scheduleStore.tsx";
import { makeId } from "../lib/ids.ts";
import type { Classroom, ClassGroup, Subject, Teacher } from "../types.ts";

type Tab = "classGroup" | "teacher" | "classroom" | "subject";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 dark:border-zinc-700 dark:bg-zinc-900";

export const DictionariesModal: React.FC<{ onClose: () => void; initialShiftId?: string }> = ({ onClose, initialShiftId }) => {
  const { t } = useUI();
  const { state, dispatch } = useScheduleStore();
  const [tab, setTab] = useState<Tab>("classGroup");
  const [query, setQuery] = useState("");
  const [newClassShift, setNewClassShift] = useState(initialShiftId ?? state.shifts[0]?.id ?? "");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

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

  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: "classGroup", label: t("dict.classes"), count: state.classGroups.length },
    { id: "teacher", label: t("dict.teachers"), count: state.teachers.length },
    { id: "classroom", label: t("dict.rooms"), count: state.classrooms.length },
    { id: "subject", label: t("dict.subjects"), count: state.subjects.length },
  ];

  const confirmDelete = (kind: Tab, id: string) => {
    setConfirmId(null);
    if (kind === "classGroup") dispatch({ type: "classGroup/remove", id });
    if (kind === "teacher") dispatch({ type: "teacher/remove", id });
    if (kind === "classroom") dispatch({ type: "classroom/remove", id });
    if (kind === "subject") dispatch({ type: "subject/remove", id });
  };

  const renderRow = (kind: Tab, id: string, name: string, extra?: React.ReactNode) => {
    const count = usageCount.get(id) ?? 0;
    const isEditing = editingId === id;
    return (
      <li
        key={id}
        className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 dark:border-zinc-800"
      >
        <div className="min-w-0 flex-1">
          {isEditing ? (
            <InlineEditor
              kind={kind}
              id={id}
              onDone={() => setEditingId(null)}
            />
          ) : (
            <>
              <p className="truncate text-sm font-medium">{name}</p>
              {extra ? <div className="mt-0.5">{extra}</div> : null}
              {count > 0 ? (
                <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                  {t("dict.usage", { count })}
                </p>
              ) : null}
            </>
          )}
        </div>
        {isEditing ? null : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setEditingId(id)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
              aria-label={`${t("action.rename")}: ${name}`}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              onClick={() => setConfirmId(id)}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              aria-label={`${t("action.delete")}: ${name}`}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {confirmId === id ? (
          <div className="flex w-full items-center gap-2 rounded-lg bg-red-50 px-2 py-1.5 text-[12px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
            <span className="flex-1">{t("dict.deleteConfirm", { name })}</span>
            <button
              type="button"
              onClick={() => confirmDelete(kind, id)}
              className="rounded bg-red-600 px-2 py-1 font-semibold text-white"
            >
              {t("action.delete")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmId(null)}
              className="rounded border border-red-300 px-2 py-1"
            >
              {t("action.cancel")}
            </button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <Modal
      title={t("dict.title")}
      subtitle={t("dict.subjectHint")}
      onClose={onClose}
      width="max-w-3xl"
    >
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
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }`}
          >
            {item.label}
            <span className="ml-1.5 font-mono text-[11px] opacity-70">{item.count}</span>
          </button>
        ))}
      </div>

      <div className="mt-4">
        <label className="mb-3 block text-sm font-medium">Поиск в списке<input className={inputClass} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Введите название или фамилию" /></label>
        {tab === "classGroup" ? (
          <ul className="flex flex-col gap-1.5">
            {state.classGroups
              .slice()
              .sort((a, b) => a.order - b.order)
              .filter(group => group.name.toLowerCase().includes(query.trim().toLowerCase()))
              .map((group) =>
                renderRow(
                  "classGroup",
                  group.id,
                  group.name,
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {state.shifts.find((s) => s.id === group.shiftId)?.name ?? ""}
                  </span>,
                ),
              )}
            <li><label className="block text-sm font-medium">Смена для нового класса <select className={inputClass} value={newClassShift} onChange={e => setNewClassShift(e.target.value)}>{state.shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></li>
            <AddRow
              placeholder="Название класса или несколько через запятую (5А, 5Б, 6А)"
              onAdd={(raw) => {
                const shiftId = newClassShift;
                let order = state.classGroups.length;
                for (const name of raw.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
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
          </ul>
        ) : null}

        {tab === "teacher" ? (
          <ul className="flex flex-col gap-1.5">
            {state.teachers.filter(teacher => `${teacher.fullName} ${teacher.position ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())).map((teacher) =>
              renderRow(
                "teacher",
                teacher.id,
                teacher.fullName,
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {teacher.position ? `${teacher.position} · ` : ""}{teacher.subjects
                    .map((id) => state.subjects.find((s) => s.id === id)?.shortName ?? "")
                    .filter(Boolean)
                    .join(", ") || "—"}
                </span>,
              ),
            )}
            <AddRow
              placeholder="ФИО педагогов через запятую"
              onAdd={(name) => {
                for (const fullName of name.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)) {
                  const teacher: Teacher = { id: makeId("teacher"), fullName, subjects: [] };
                  dispatch({ type: "teacher/add", teacher });
                }
              }}
            />
          </ul>
        ) : null}

        {tab === "classroom" ? (
          <ul className="flex flex-col gap-1.5">
            {state.classrooms.filter(room => `${room.name} ${room.floor ?? ""} ${room.role ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())).map((room) =>
              renderRow(
                "classroom",
                room.id,
                room.name,
                room.floor || room.role || room.capacity ? (
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {[room.floor && `${room.floor} этаж`, room.role, room.capacity && `${room.capacity} ${t("dict.capacity").toLowerCase()}`].filter(Boolean).join(" · ")}
                  </span>
                ) : null,
              ),
            )}
            <AddRow
              placeholder={t("dict.roomName")}
              onAdd={(name) => {
                const room: Classroom = { id: makeId("room"), name };
                dispatch({ type: "classroom/add", classroom: room });
              }}
            />
          </ul>
        ) : null}

        {tab === "subject" ? (
          <ul className="flex flex-col gap-1.5">
            {state.subjects.filter(subject => subject.name.toLowerCase().includes(query.trim().toLowerCase())).map((subject) =>
              renderRow("subject", subject.id, `${subject.name} (${subject.shortName})`),
            )}
            <AddRow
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
          </ul>
        ) : null}
      </div>
    </Modal>
  );
};

/** Поле быстрого добавления записи в справочник. */
const AddRow: React.FC<{ placeholder: string; onAdd: (value: string) => void }> = ({
  placeholder,
  onAdd,
}) => {
  const { t } = useUI();
  const [value, setValue] = useState("");
  return (
    <li className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-300 px-2.5 py-2 dark:border-zinc-700">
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
        className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-40 dark:bg-white dark:text-zinc-900"
      >
        <Plus size={14} />
        {t("action.add")}
      </button>
    </li>
  );
};

/** Встроенное редактирование записи справочника. */
const InlineEditor: React.FC<{ kind: Tab; id: string; onDone: () => void }> = ({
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
  const [subjects, setSubjects] = useState<string[]>(teacher?.subjects ?? []);

  const save = () => {
    if (!name.trim()) return;
    if (kind === "classGroup") {
      if (classGroup && shiftId !== classGroup.shiftId && state.lessons.some(l => l.classGroupId === id)) {
        window.alert("Сначала удалите или перенесите уроки этого класса: у другой смены другое время занятий.");
        return;
      }
      dispatch({ type: "classGroup/update", id, patch: { name: name.trim(), shiftId } });
    }
    if (kind === "teacher") {
      dispatch({ type: "teacher/update", id, patch: { fullName: name.trim(), subjects, position: position.trim() } });
    }
    if (kind === "classroom") {
      dispatch({ type: "classroom/update", id, patch: { name: name.trim(), floor: floor.trim(), role: role.trim() } });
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
    <div className="flex flex-col gap-1.5">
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
            className={`${inputClass} w-24`}
            value={shortName}
            placeholder={t("dict.shortName")}
            onChange={(event) => setShortName(event.target.value)}
          />
        ) : null}
        <button
          type="button"
          onClick={save}
          className="rounded-lg bg-zinc-900 px-2.5 text-white dark:bg-white dark:text-zinc-900"
          aria-label={t("action.save")}
        >
          <Check size={15} />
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
      ) : null}

      {kind === "classroom" && <div className="flex gap-2"><label className="flex-1 text-sm">Этаж<input className={inputClass} value={floor} onChange={e => setFloor(e.target.value)} /></label><label className="flex-1 text-sm">Назначение кабинета<input className={inputClass} value={role} onChange={e => setRole(e.target.value)} placeholder="Например, физика" /></label></div>}
      {kind === "teacher" && <label className="text-sm">Должность<input className={inputClass} value={position} onChange={e => setPosition(e.target.value)} placeholder="Например, учитель" /></label>}
      {kind === "teacher" ? (
        <div className="flex flex-wrap gap-1">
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
                className={`rounded-lg px-2 py-0.5 text-[11px] transition ${
                  active
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                }`}
              >
                {item.shortName}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
