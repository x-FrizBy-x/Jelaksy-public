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

import { PATCH } from "@/app/api/projects/[id]/route";
import {
  MAX_PROJECT_DESCRIPTION_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
} from "@/lib/project-planning";

const context = { params: Promise.resolve({ id: "proj-1" }) };
const request = (body: unknown) =>
  new Request("http://localhost/api/projects/proj-1", {
    method: "PATCH",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const stored = { id: "proj-1", ownerId: 1, name: "Old", description: "Old description" };

beforeEach(() => {
  vi.resetAllMocks();
  getCurrentUser.mockResolvedValue({ id: 1 });
  findFirst.mockResolvedValue(stored);
  updateMany.mockResolvedValue({ count: 1 });
});

describe("PATCH /api/projects/[id] (name and description)", () => {
  it("returns 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    const response = await PATCH(request({ name: "New" }), context);
    expect(response.status).toBe(401);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("returns 404 for a project the user does not own", async () => {
    findFirst.mockResolvedValue(null);
    const response = await PATCH(request({ name: "New" }), context);
    expect(response.status).toBe(404);
    expect(findFirst).toHaveBeenCalledWith({ where: { id: "proj-1", ownerId: 1 } });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("saves a trimmed name and description, scoped to the owner", async () => {
    findFirst
      .mockResolvedValueOnce(stored)
      .mockResolvedValueOnce({ ...stored, name: "New", description: "New description" });

    const response = await PATCH(
      request({ name: "  New  ", description: "\nNew description  " }),
      context
    );

    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "proj-1", ownerId: 1 },
      data: { name: "New", description: "New description" },
    });
    await expect(response.json()).resolves.toMatchObject({
      name: "New",
      description: "New description",
    });
  });

  it("updates only the fields it is given", async () => {
    await PATCH(request({ description: "Only this" }), context);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "proj-1", ownerId: 1 },
      data: { description: "Only this" },
    });
  });

  it.each([
    ["an empty name", { name: "   " }],
    ["a non-string name", { name: 42 }],
    ["an empty description", { description: "" }],
    ["a too-long name", { name: "n".repeat(MAX_PROJECT_NAME_LENGTH + 1) }],
    ["a too-long description", { description: "d".repeat(MAX_PROJECT_DESCRIPTION_LENGTH + 1) }],
    ["no fields", {}],
    ["only unknown fields", { roadmap: null, ownerId: 2 }],
    ["an array body", ["name"]],
  ])("rejects %s with 400", async (_label, body) => {
    const response = await PATCH(request(body), context);
    expect(response.status).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("accepts values at the length limits", async () => {
    const name = "n".repeat(MAX_PROJECT_NAME_LENGTH);
    const description = "d".repeat(MAX_PROJECT_DESCRIPTION_LENGTH);
    const response = await PATCH(request({ name, description }), context);
    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "proj-1", ownerId: 1 },
      data: { name, description },
    });
  });

  it("returns 404 when the project is gone by the time it writes", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    const response = await PATCH(request({ name: "New" }), context);
    expect(response.status).toBe(404);
  });

  it("returns 500 for a body that is not JSON", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await PATCH(request("{not json"), context);
    expect(response.status).toBe(500);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
