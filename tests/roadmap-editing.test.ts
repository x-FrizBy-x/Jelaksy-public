import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectRoadmap } from "@/lib/project-planning";
import {
  applyRoadmapEdit,
  MAX_PHASE_TASKS,
  MAX_ROADMAP_PHASES,
  RoadmapEditSchema,
  tasksUncheckedBy,
  type RoadmapEdit,
} from "@/lib/roadmap-editing";

const roadmap = (): ProjectRoadmap => ({
  title: "Plan",
  summary: "S",
  phases: [
    { id: "p1", title: "A", description: "", tasks: ["a1", "a2"], taskIds: ["t1", "t2"], taskCompletion: [true, true] },
    { id: "p2", title: "B", description: "", tasks: ["b1"], taskIds: ["t3"], taskCompletion: [true] },
  ],
});

let counter = 0;
const newId = () => `new-${++counter}`;
const apply = (edit: RoadmapEdit, from: ProjectRoadmap | null = roadmap()) => {
  const result = applyRoadmapEdit(from, edit, "Project", newId);
  if (!result.ok) throw new Error(result.message);
  return result.roadmap;
};

beforeEach(() => {
  counter = 0;
});

describe("applyRoadmapEdit", () => {
  it("starts a roadmap when adding the first phase", () => {
    const result = apply({ type: "addPhase", title: "Start", description: "" }, null);
    expect(result.title).toBe("Project");
    expect(result.phases).toEqual([
      expect.objectContaining({ id: "new-1", title: "Start", tasks: [], taskIds: [] }),
    ]);
  });

  it("refuses non-add edits when there is no roadmap", () => {
    const result = applyRoadmapEdit(null, { type: "deletePhase", phaseId: "p1" });
    expect(result).toMatchObject({ ok: false, reason: "not-found" });
  });

  it("renames a task and keeps its id and completion", () => {
    const result = apply({ type: "updateTask", phaseId: "p1", taskId: "t2", text: "renamed" });
    expect(result.phases[0]).toMatchObject({ tasks: ["a1", "renamed"], taskIds: ["t1", "t2"], taskCompletion: [true, true] });
  });

  it("moves a task with its completion", () => {
    const result = apply({ type: "moveTask", phaseId: "p1", taskId: "t2", toIndex: 0 });
    expect(result.phases[0]).toMatchObject({ tasks: ["a2", "a1"], taskIds: ["t2", "t1"], taskCompletion: [true, true] });
  });

  it("clamps a task move past the end to the last place", () => {
    const result = apply({ type: "moveTask", phaseId: "p1", taskId: "t1", toIndex: 9 });
    expect(result.phases[0].taskIds).toEqual(["t2", "t1"]);
  });

  it("rejects a negative or fractional task index", () => {
    for (const toIndex of [-1, 1.5]) {
      expect(RoadmapEditSchema.safeParse({ type: "moveTask", phaseId: "p1", taskId: "t1", toIndex }).success).toBe(false);
    }
  });

  it("leaves the order alone when a phase moves to its own place", () => {
    const result = apply({ type: "movePhase", phaseId: "p1", toIndex: 0 });
    expect(result.phases.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("moves a phase", () => {
    const result = apply({ type: "movePhase", phaseId: "p1", toIndex: 1 });
    expect(result.phases.map((p) => p.id)).toEqual(["p2", "p1"]);
  });

  it("adding an unfinished task un-completes later tasks (tasks complete in order)", () => {
    const result = apply({ type: "addTask", phaseId: "p1", text: "a3" });
    expect(result.phases[0]).toMatchObject({ tasks: ["a1", "a2", "a3"], taskCompletion: [true, true, false], completed: false });
    expect(result.phases[1].taskCompletion).toEqual([false]);
    expect(tasksUncheckedBy(roadmap(), result)).toBe(1);
  });

  it("does not count deleted finished tasks as unchecked", () => {
    const result = apply({ type: "deleteTask", phaseId: "p1", taskId: "t1" });
    expect(tasksUncheckedBy(roadmap(), result)).toBe(0);
  });

  it("deletes a task and a phase", () => {
    expect(apply({ type: "deleteTask", phaseId: "p1", taskId: "t1" }).phases[0].taskIds).toEqual(["t2"]);
    expect(apply({ type: "deletePhase", phaseId: "p1" }).phases.map((p) => p.id)).toEqual(["p2"]);
  });

  it("gives legacy roadmaps positional ids", () => {
    const legacy: ProjectRoadmap = { title: "L", summary: "", phases: [{ title: "A", description: "", tasks: ["x"] }] };
    const result = apply({ type: "updateTask", phaseId: "legacy-phase-0", taskId: "legacy-task-0-0", text: "y" }, legacy);
    expect(result.phases[0]).toMatchObject({ id: "legacy-phase-0", tasks: ["y"], taskIds: ["legacy-task-0-0"] });
  });

  it("reports unknown phases and tasks", () => {
    expect(applyRoadmapEdit(roadmap(), { type: "deletePhase", phaseId: "nope" })).toMatchObject({ ok: false, reason: "not-found" });
    expect(applyRoadmapEdit(roadmap(), { type: "deleteTask", phaseId: "p1", taskId: "nope" })).toMatchObject({ ok: false, reason: "not-found" });
  });

  it("enforces the phase and task limits", () => {
    const full: ProjectRoadmap = {
      title: "F",
      summary: "",
      phases: Array.from({ length: MAX_ROADMAP_PHASES }, (_, i) => ({
        id: `p${i}`, title: `P${i}`, description: "",
        tasks: Array.from({ length: MAX_PHASE_TASKS }, (_, t) => `t${t}`),
      })),
    };
    expect(applyRoadmapEdit(full, { type: "addPhase", title: "X", description: "" })).toMatchObject({ ok: false, reason: "limit" });
    expect(applyRoadmapEdit(full, { type: "addTask", phaseId: "p0", text: "X" })).toMatchObject({ ok: false, reason: "limit" });
  });
});

describe("RoadmapEditSchema", () => {
  it("trims text and rejects blanks, overlong text and extra keys", () => {
    expect(RoadmapEditSchema.parse({ type: "addTask", phaseId: "p1", text: "  hi  " })).toEqual({ type: "addTask", phaseId: "p1", text: "hi" });
    expect(RoadmapEditSchema.safeParse({ type: "addTask", phaseId: "p1", text: "   " }).success).toBe(false);
    expect(RoadmapEditSchema.safeParse({ type: "addTask", phaseId: "p1", text: "x".repeat(301) }).success).toBe(false);
    expect(RoadmapEditSchema.safeParse({ type: "deletePhase", phaseId: "p1", extra: 1 }).success).toBe(false);
    expect(RoadmapEditSchema.safeParse({ type: "movePhase", phaseId: "p1", toIndex: -1 }).success).toBe(false);
  });
});
