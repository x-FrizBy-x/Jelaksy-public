"use client";

import { useState, type FormEvent } from "react";
import {
  MAX_PROJECT_DESCRIPTION_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
} from "@/lib/project-planning";
import styles from "./ProjectChat.module.css";

export type ProjectDetails = { name: string; description: string };

// Inline editor for the project's name and description (the description feeds
// the assistant's system prompt). Saves through PATCH /api/projects/[id].
export default function ProjectDetailsForm({
  projectId,
  details,
  onSaved,
  onCancel,
}: {
  projectId: string;
  details: ProjectDetails;
  onSaved: (details: ProjectDetails) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(details.name);
  const [description, setDescription] = useState(details.description);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const changed =
    name.trim() !== details.name || description.trim() !== details.description;
  const valid = name.trim() !== "" && description.trim() !== "";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !valid) return;
    if (!changed) {
      onCancel();
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not save the project details.");
      }
      onSaved({ name: data.name, description: data.description });
    } catch (saveError) {
      console.error("Failed to update project details:", saveError);
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the project details. Please try again."
      );
      setSaving(false);
    }
  }

  return (
    <form
      className={styles.detailsForm}
      onSubmit={save}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !saving) onCancel();
      }}
    >
      <label>
        <span>Name</span>
        <input
          value={name}
          maxLength={MAX_PROJECT_NAME_LENGTH}
          onChange={(event) => setName(event.target.value)}
          disabled={saving}
          required
          autoFocus
        />
      </label>
      <label>
        <span>Description</span>
        <textarea
          value={description}
          maxLength={MAX_PROJECT_DESCRIPTION_LENGTH}
          onChange={(event) => setDescription(event.target.value)}
          disabled={saving}
          required
          rows={4}
        />
      </label>
      <p className={styles.editHint}>
        The assistant reads the description, so changes apply from your next message.
      </p>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.editSaveRow}>
        <button type="button" className={styles.editSecondary} disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={styles.editPrimary} disabled={saving || !valid}>
          {saving ? "Saving..." : "Save details"}
        </button>
      </div>
    </form>
  );
}
