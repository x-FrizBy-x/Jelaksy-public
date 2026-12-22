"use client";

import { useState, type FormEvent } from "react";
import {
  MAX_PHASE_DESCRIPTION_LENGTH,
  MAX_PHASE_TITLE_LENGTH,
  MAX_TASK_TEXT_LENGTH,
  type RoadmapEdit,
} from "@/lib/roadmap-editing";
import styles from "./ProjectChat.module.css";

/** Sends one edit; resolves true when it was saved. */
export type EditRoadmap = (edit: RoadmapEdit) => Promise<boolean>;

type MoveProps = {
  label: string;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
};

function ItemControls({ label, isFirst, isLast, busy, onMove, onDelete }: MoveProps) {
  return (
    <span className={styles.editControls}>
      <button type="button" disabled={busy || isFirst} onClick={() => onMove(-1)} aria-label={`Move ${label} up`} title="Move up">↑</button>
      <button type="button" disabled={busy || isLast} onClick={() => onMove(1)} aria-label={`Move ${label} down`} title="Move down">↓</button>
      <button type="button" className={styles.editDelete} disabled={busy} onClick={onDelete} aria-label={`Delete ${label}`} title="Delete">×</button>
    </span>
  );
}

/** Title and description of one phase, saved together, plus move/delete. */
export function PhaseEditFields({
  phaseId, number, title, description, isFirst, isLast, busy, onEdit, onDelete,
}: {
  phaseId: string;
  number: number;
  title: string;
  description: string;
  isFirst: boolean;
  isLast: boolean;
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
          isFirst={isFirst}
          isLast={isLast}
          busy={busy}
          onMove={(direction) => void onEdit({ type: "movePhase", phaseId, direction })}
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

/** One task's text, saved on Enter or when the field loses focus. */
export function TaskEditRow({
  phaseId, taskId, label, text, isFirst, isLast, busy, onEdit, onDelete,
}: {
  phaseId: string;
  taskId: string;
  label: string;
  text: string;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  onEdit: EditRoadmap;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(text);

  function commit() {
    const next = draft.trim();
    if (!next) setDraft(text);
    else if (next !== text) void onEdit({ type: "updateTask", phaseId, taskId, text: next });
  }

  return (
    <li className={`${styles.taskItem} ${styles.editRow}`}>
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
        isFirst={isFirst}
        isLast={isLast}
        busy={busy}
        onMove={(direction) => void onEdit({ type: "moveTask", phaseId, taskId, direction })}
        onDelete={onDelete}
      />
    </li>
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

export function AddTaskForm({ phaseId, busy, onEdit }: { phaseId: string; busy: boolean; onEdit: EditRoadmap }) {
  return (
    <AddForm
      label="Add task"
      placeholder="New task"
      maxLength={MAX_TASK_TEXT_LENGTH}
      busy={busy}
      onAdd={(text) => onEdit({ type: "addTask", phaseId, text })}
    />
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
