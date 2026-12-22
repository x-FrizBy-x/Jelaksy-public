import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, findFirst, updateMany } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser }));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findFirst, updateMany } },
}));

import { PATCH } from "@/app/api/projects/[id]/roadmap/route";

const context = { params: Promise.resolve({ id: "proj-1" }) };
const request = (body: unknown) =>
  new Request("http://localhost/api/projects/proj-1/roadmap", {
    method: "PATCH",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const stored = (roadmap: unknown, version = 0) => ({
  id: "proj-1",
  ownerId: 1,
  name: "My project",
  version,
  roadmap,
});
const savedRoadmap = {
  title: "Plan",
  summary: "S",
  phases: [{ id: "p1", title: "A", description: "", tasks: ["a1"], taskIds: ["t1"] }],
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("PATCH /api/projects/[id]/roadmap", () => {
  it("returns 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    const response = await PATCH(request({ type: "deletePhase", phaseId: "p1" }), context);
    expect(response.status).toBe(401);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("returns 404 for a project the user does not own", async () => {
    getCurrentUser.mockResolvedValue({ id: 2 });
    findFirst.mockResolvedValue(null);
    const response = await PATCH(request({ type: "deletePhase", phaseId: "p1" }), context);
    expect(response.status).toBe(404);
    expect(findFirst).toHaveBeenCalledWith({ where: { id: "proj-1", ownerId: 2 } });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects bad JSON and invalid edits with 400", async () => {
    getCurrentUser.mockResolvedValue({ id: 1 });
    expect((await PATCH(request("{"), context)).status).toBe(400);
    const response = await PATCH(request({ type: "addTask", phaseId: "p1", text: " " }), context);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Task text is required" });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("starts a roadmap named after the project", async () => {
    getCurrentUser.mockResolvedValue({ id: 1 });
    findFirst.mockResolvedValue(stored(null));
    updateMany.mockResolvedValue({ count: 1 });
    const response = await PATCH(request({ type: "addPhase", title: "Start" }), context);
    expect(response.status).toBe(200);
    const { roadmap } = await response.json();
    expect(roadmap).toMatchObject({ title: "My project", phases: [{ title: "Start", tasks: [] }] });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "proj-1", ownerId: 1, version: 0 },
      data: { roadmap, version: { increment: 1 } },
    });
  });

  it("returns 404 for an unknown task", async () => {
    getCurrentUser.mockResolvedValue({ id: 1 });
    findFirst.mockResolvedValue(stored(savedRoadmap));
    const response = await PATCH(request({ type: "deleteTask", phaseId: "p1", taskId: "nope" }), context);
    expect(response.status).toBe(404);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("re-reads and retries when the version changed, then gives up with 409", async () => {
    getCurrentUser.mockResolvedValue({ id: 1 });
    findFirst.mockResolvedValueOnce(stored(savedRoadmap, 0)).mockResolvedValueOnce(stored(savedRoadmap, 1));
    updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    const response = await PATCH(request({ type: "updateTask", phaseId: "p1", taskId: "t1", text: "new" }), context);
    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: "proj-1", ownerId: 1, version: 1 } }));

    findFirst.mockResolvedValue(stored(savedRoadmap));
    updateMany.mockResolvedValue({ count: 0 });
    expect((await PATCH(request({ type: "deletePhase", phaseId: "p1" }), context)).status).toBe(409);
  });
});
