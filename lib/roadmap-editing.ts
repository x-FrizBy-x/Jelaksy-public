import { z } from "zod";
import {
  ensureRoadmapIds,
  isRoadmapTaskComplete,
  normalizeRoadmapTaskProgress,
  type ProjectRoadmap,
} from "@/lib/project-planning";

export const MAX_ROADMAP_PHASES = 20;
export const MAX_PHASE_TASKS = 30;
export const MAX_PHASE_TITLE_LENGTH = 120;
export const MAX_PHASE_DESCRIPTION_LENGTH = 500;
export const MAX_TASK_TEXT_LENGTH = 300;

const id = z.string().min(1).max(100);
const phaseTitle = z.string().trim().min(1, "Phase title is required").max(MAX_PHASE_TITLE_LENGTH, `Phase title must be ${MAX_PHASE_TITLE_LENGTH} characters or fewer`);
const phaseDescription = z.string().trim().max(MAX_PHASE_DESCRIPTION_LENGTH, `Phase description must be ${MAX_PHASE_DESCRIPTION_LENGTH} characters or fewer`);
const taskText = z.string().trim().min(1, "Task text is required").max(MAX_TASK_TEXT_LENGTH, `Task must be ${MAX_TASK_TEXT_LENGTH} characters or fewer`);

/** One hand edit to a roadmap. Phases and tasks are named by ID, not position. */
export const RoadmapEditSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("addPhase"), title: phaseTitle, description: phaseDescription.default("") }).strict(),
  z.object({ type: z.literal("updatePhase"), phaseId: id, title: phaseTitle, description: phaseDescription }).strict(),
  z.object({ type: z.literal("deletePhase"), phaseId: id }).strict(),
  /** Moves a phase to `toIndex` (clamped to the last place). */
  z.object({ type: z.literal("movePhase"), phaseId: id, toIndex: z.number().int().min(0).max(MAX_ROADMAP_PHASES - 1) }).strict(),
  z.object({ type: z.literal("addTask"), phaseId: id, text: taskText }).strict(),
  z.object({ type: z.literal("updateTask"), phaseId: id, taskId: id, text: taskText }).strict(),
  z.object({ type: z.literal("deleteTask"), phaseId: id, taskId: id }).strict(),
  /** Moves a task to `toIndex` within its phase (clamped to the last place). */
  z.object({ type: z.literal("moveTask"), phaseId: id, taskId: id, toIndex: z.number().int().min(0).max(MAX_PHASE_TASKS - 1) }).strict(),
]);

export type RoadmapEdit = z.infer<typeof RoadmapEditSchema>;

export type ApplyRoadmapEditResult =
  | { ok: true; roadmap: ProjectRoadmap }
  | { ok: false; reason: "not-found" | "limit"; message: string };

type Phase = ProjectRoadmap["phases"][number];
type Task = { text: string; id: string; done: boolean };

const tasksOf = (phase: Phase): Task[] =>
  phase.tasks.map((text, i) => ({ text, id: phase.taskIds![i], done: isRoadmapTaskComplete(phase, i) }));

const withTasks = (phase: Phase, tasks: Task[]): Phase => ({
  ...phase,
  tasks: tasks.map((t) => t.text),
  taskIds: tasks.map((t) => t.id),
  taskCompletion: tasks.map((t) => t.done),
});

function moveTo<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(Math.min(to, next.length), 0, item);
  return next;
}

const notFound = (what: string): ApplyRoadmapEditResult => ({ ok: false, reason: "not-found", message: `${what} was not found` });

/**
 * Applies one edit. `roadmap` may be null only for "addPhase", which then
 * starts a roadmap titled `newRoadmapTitle`. Completion moves with its task;
 * progress is then re-normalized, so a new unfinished task before finished
 * ones un-completes them (tasks complete in order).
 */
export function applyRoadmapEdit(
  roadmap: ProjectRoadmap | null,
  edit: RoadmapEdit,
  newRoadmapTitle = "Project roadmap",
  newId: () => string = () => crypto.randomUUID()
): ApplyRoadmapEditResult {
  if (!roadmap && edit.type !== "addPhase") return notFound("Project roadmap");
  const current = ensureRoadmapIds(roadmap ?? { title: newRoadmapTitle, summary: "", phases: [] });
  const phases = current.phases;

  if (edit.type === "addPhase") {
    if (phases.length >= MAX_ROADMAP_PHASES) {
      return { ok: false, reason: "limit", message: `A roadmap can have at most ${MAX_ROADMAP_PHASES} phases` };
    }
    const phase: Phase = { id: newId(), title: edit.title, description: edit.description, tasks: [], taskIds: [], taskCompletion: [] };
    return done({ ...current, phases: [...phases, phase] });
  }

  const phaseIndex = phases.findIndex((p) => p.id === edit.phaseId);
  if (phaseIndex < 0) return notFound("Phase");
  const phase = phases[phaseIndex];
  const replace = (next: Phase) => done({ ...current, phases: phases.map((p, i) => (i === phaseIndex ? next : p)) });

  switch (edit.type) {
    case "updatePhase":
      return replace({ ...phase, title: edit.title, description: edit.description });
    case "deletePhase":
      return done({ ...current, phases: phases.filter((_, i) => i !== phaseIndex) });
    case "movePhase":
      return done({ ...current, phases: moveTo(phases, phaseIndex, edit.toIndex) });
    case "addTask": {
      if (phase.tasks.length >= MAX_PHASE_TASKS) {
        return { ok: false, reason: "limit", message: `A phase can have at most ${MAX_PHASE_TASKS} tasks` };
      }
      return replace(withTasks(phase, [...tasksOf(phase), { text: edit.text, id: newId(), done: false }]));
    }
  }

  const tasks = tasksOf(phase);
  const taskIndex = tasks.findIndex((t) => t.id === edit.taskId);
  if (taskIndex < 0) return notFound("Task");

  switch (edit.type) {
    case "updateTask":
      return replace(withTasks(phase, tasks.map((t, i) => (i === taskIndex ? { ...t, text: edit.text } : t))));
    case "deleteTask":
      return replace(withTasks(phase, tasks.filter((_, i) => i !== taskIndex)));
    case "moveTask":
      return replace(withTasks(phase, moveTo(tasks, taskIndex, edit.toIndex)));
  }
}

function done(roadmap: ProjectRoadmap): ApplyRoadmapEditResult {
  return { ok: true, roadmap: normalizeRoadmapTaskProgress(roadmap) };
}

/**
 * How many tasks that were finished before an edit are still there but no
 * longer finished after it (an edit's side effect, since tasks complete in
 * order). Deleted tasks don't count. The UI asks before such an edit.
 */
export function tasksUncheckedBy(before: ProjectRoadmap | null, after: ProjectRoadmap): number {
  const finished = new Set<string>();
  for (const phase of before ? ensureRoadmapIds(before).phases : []) {
    phase.taskIds!.forEach((taskId, i) => {
      if (isRoadmapTaskComplete(phase, i)) finished.add(taskId);
    });
  }
  return ensureRoadmapIds(after).phases.reduce(
    (sum, phase) =>
      sum + phase.taskIds!.filter((taskId, i) => finished.has(taskId) && !isRoadmapTaskComplete(phase, i)).length,
    0
  );
}
