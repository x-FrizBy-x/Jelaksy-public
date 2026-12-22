"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  MAX_PHASE_DESCRIPTION_LENGTH,
  MAX_PHASE_TITLE_LENGTH,
  MAX_TASK_TEXT_LENGTH,
  type RoadmapEdit,
} from "@/lib/roadmap-editing";
import styles from "./ProjectChat.module.css";
import { useDragReorder } from "./useDragReorder";

/** Sends one edit; resolves true when it was saved. */
export type EditRoadmap = (edit: RoadmapEdit) => Promise<boolean>;

function ItemControls({ label, busy, onDelete }: { label: string; busy: boolean; onDelete: () => void }) {
  return (
    <span className={styles.editControls}>
      <button type="button" className={styles.editDelete} disabled={busy} onClick={onDelete} aria-label={`Delete ${label}`} title="Delete">×</button>
    </span>
  );
}

/** Title and description of one phase, saved together, plus delete. */
export function PhaseEditFields({
  phaseId, number, title, description, busy, onEdit, onDelete,
}: {
  phaseId: string;
  number: number;
  title: string;
  description: string;
  busy: boolean;
  onEdit: EditRoadmap;
  onDelete: () => void;
}) {
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftDescription, setDraftDescription] = useState(description);
  const changed = draftTitle.trim() !== title || draftDescription.trim() !== description;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || !draftTitle.trim()) return;
    await onEdit({ type: "updatePhase", phaseId, title: draftTitle, description: draftDescription });
  }

  return (
    <form className={styles.phaseEditor} onSubmit={save}>
      <div className={styles.editRow}>
        <input
          aria-label={`Phase ${number} title`}
          value={draftTitle}
          maxLength={MAX_PHASE_TITLE_LENGTH}
          onChange={(event) => setDraftTitle(event.target.value)}
          disabled={busy}
          required
        />
        <ItemControls
          label={`phase ${number}`}
          busy={busy}
          onDelete={onDelete}
        />
      </div>
      <textarea
        aria-label={`Phase ${number} description`}
        placeholder="What this phase is about (optional)"
        value={draftDescription}
        maxLength={MAX_PHASE_DESCRIPTION_LENGTH}
        onChange={(event) => setDraftDescription(event.target.value)}
        disabled={busy}
        rows={2}
      />
      {changed && (
        <div className={styles.editSaveRow}>
          <button type="button" className={styles.editSecondary} disabled={busy} onClick={() => { setDraftTitle(title); setDraftDescription(description); }}>Cancel</button>
          <button type="submit" className={styles.editPrimary} disabled={busy || !draftTitle.trim()}>Save phase</button>
        </div>
      )}
    </form>
  );
}

/**
 * A phase's tasks in edit mode. Each row's bullet is a drag handle (see
 * `useDragReorder`); a small "+" under the list adds a task.
 */
export function TaskEditList({
  phaseId, phaseNumber, tasks, taskIds, busy, onEdit,
}: {
  phaseId: string;
  phaseNumber: number;
  tasks: string[];
  taskIds: string[];
  busy: boolean;
  onEdit: EditRoadmap;
}) {
  const { listRef, handleProps, shiftOf, draggingIndex } = useDragReorder<HTMLUListElement>({
    count: tasks.length,
    busy,
    onMove: (from, to) => void onEdit({ type: "moveTask", phaseId, taskId: taskIds[from], toIndex: to }),
  });

  return (
    <>
      <ul ref={listRef} className={`${styles.taskList} ${styles.taskEditList}`}>
        {tasks.map((task, index) => {
          const label = `task ${index + 1} in phase ${phaseNumber}`;
          return (
            <TaskEditRow
              key={`${taskIds[index]}\n${task}`}
              phaseId={phaseId}
              taskId={taskIds[index]}
              label={label}
              text={task}
              busy={busy}
              dragging={draggingIndex === index}
              shift={shiftOf(index)}
              onEdit={onEdit}
              handle={
                <button
                  type="button"
                  className={styles.dragHandle}
                  aria-label={`Reorder ${label}: drag, or press the up and down arrow keys`}
                  title="Drag to reorder"
                  {...handleProps(index)}
                >
                  <span aria-hidden="true" />
                </button>
              }
            />
          );
        })}
      </ul>
      <AddTaskRow phaseId={phaseId} phaseNumber={phaseNumber} busy={busy} onEdit={onEdit} />
    </>
  );
}

/** One task's text, saved on Enter or when the field loses focus. */
function TaskEditRow({
  phaseId, taskId, label, text, busy, dragging, shift, handle, onEdit,
}: {
  phaseId: string;
  taskId: string;
  label: string;
  text: string;
  busy: boolean;
  dragging: boolean;
  /** Pixels to shift the row by while a drag is on, or null when none is. */
  shift: number | null;
  handle: ReactNode;
  onEdit: EditRoadmap;
}) {
  const [draft, setDraft] = useState(text);

  function commit() {
    const next = draft.trim();
    if (!next) setDraft(text);
    else if (next !== text) void onEdit({ type: "updateTask", phaseId, taskId, text: next });
  }

  return (
    <li
      className={`${styles.taskItem} ${styles.editRow} ${shift !== null ? styles.dragShifting : ""} ${dragging ? styles.dragging : ""}`}
      style={shift ? { transform: `translateY(${shift}px)` } : undefined}
    >
      {handle}
      <input
        aria-label={`${label} text`}
        value={draft}
        maxLength={MAX_TASK_TEXT_LENGTH}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === "Escape") setDraft(text);
        }}
        disabled={busy}
      />
      <ItemControls
        label={label}
        busy={busy}
        onDelete={() => void onEdit({ type: "deleteTask", phaseId, taskId })}
      />
    </li>
  );
}

/**
 * A small "+" in the bullet column. It opens a field: Enter adds the task and
 * keeps the field open for the next one; Esc, or leaving it empty, closes it.
 */
function AddTaskRow({ phaseId, phaseNumber, busy, onEdit }: { phaseId: string; phaseNumber: number; busy: boolean; onEdit: EditRoadmap }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function close() {
    setOpen(false);
    setValue("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value.trim()) return close();
    if (busy) return;
    if (await onEdit({ type: "addTask", phaseId, text: value })) setValue("");
    inputRef.current?.focus();
  }

  if (!open) {
    return (
      <button
        type="button"
        className={styles.addTaskButton}
        disabled={busy}
        onClick={() => setOpen(true)}
        aria-label={`Add a task to phase ${phaseNumber}`}
        title="Add task"
      >
        +
      </button>
    );
  }

  return (
    <form className={`${styles.editRow} ${styles.addTaskRow}`} onSubmit={submit}>
      <span className={styles.addTaskMark} aria-hidden="true">+</span>
      {/* Not disabled while saving, so focus stays here for the next task. */}
      <input
        ref={inputRef}
        autoFocus
        aria-label={`New task in phase ${phaseNumber}`}
        placeholder="New task, Enter to add"
        value={value}
        maxLength={MAX_TASK_TEXT_LENGTH}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape") close(); }}
        onBlur={() => { if (!value.trim()) close(); }}
      />
    </form>
  );
}

/** A one-field form that clears itself after a successful add. */
function AddForm({
  label, placeholder, maxLength, busy, onAdd, className,
}: {
  label: string;
  placeholder: string;
  maxLength: number;
  busy: boolean;
  onAdd: (text: string) => Promise<boolean>;
  className?: string;
}) {
  const [value, setValue] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value.trim()) return;
    if (await onAdd(value)) setValue("");
  }

  return (
    <form className={`${styles.addForm} ${className ?? ""}`} onSubmit={submit}>
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(event) => setValue(event.target.value)}
        disabled={busy}
      />
      <button type="submit" className={styles.editPrimary} disabled={busy || !value.trim()}>{label}</button>
    </form>
  );
}

export function AddPhaseForm({ busy, onEdit }: { busy: boolean; onEdit: EditRoadmap }) {
  return (
    <AddForm
      className={styles.addPhaseForm}
      label="Add phase"
      placeholder="New phase title"
      maxLength={MAX_PHASE_TITLE_LENGTH}
      busy={busy}
      onAdd={(title) => onEdit({ type: "addPhase", title, description: "" })}
    />
  );
}
