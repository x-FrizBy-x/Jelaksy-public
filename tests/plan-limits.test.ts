import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, tx, executeRaw, queryRaw } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  tx: {
    $executeRaw: vi.fn(),
    project: { count: vi.fn(), create: vi.fn() },
  },
  executeRaw: vi.fn(),
  queryRaw: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
  },
}));

import { POST } from "@/app/api/projects/route";
import { CHAT_MAX_REQUESTS, CHAT_TOKEN_BUDGET, reserveChatUsage } from "@/lib/rate-limit";

const createRequest = () =>
  new Request("http://localhost/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "Game", description: "A snake game" }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  tx.project.create.mockImplementation(({ data }) => Promise.resolve({ id: "p1", ...data }));
});

describe("POST /api/projects plan cap", () => {
  it("creates a project below the Basic cap", async () => {
    getCurrentUser.mockResolvedValue({ id: 1, plan: "Basic" });
    tx.project.count.mockResolvedValue(1);
    const response = await POST(createRequest());
    expect(response.status).toBe(201);
    expect(tx.$executeRaw).toHaveBeenCalled(); // row lock taken
    expect(tx.project.count).toHaveBeenCalledWith({ where: { ownerId: 1 } });
  });

  it("returns 403 at the Basic cap of 2", async () => {
    getCurrentUser.mockResolvedValue({ id: 1, plan: "Basic" });
    tx.project.count.mockResolvedValue(2);
    const response = await POST(createRequest());
    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("up to 2 projects");
    expect(tx.project.create).not.toHaveBeenCalled();
  });

  it("allows Pro up to 10", async () => {
    getCurrentUser.mockResolvedValue({ id: 1, plan: "Pro" });
    tx.project.count.mockResolvedValue(9);
    expect((await POST(createRequest())).status).toBe(201);
    tx.project.count.mockResolvedValue(10);
    expect((await POST(createRequest())).status).toBe(403);
  });

  it("never counts for Ultra", async () => {
    getCurrentUser.mockResolvedValue({ id: 1, plan: "Ultra" });
    const response = await POST(createRequest());
    expect(response.status).toBe(201);
    expect(tx.project.count).not.toHaveBeenCalled();
  });
});

describe("reserveChatUsage plan multiplier", () => {
  // Values interpolated into the INSERT ... WHERE statement.
  const valuesUsed = () => queryRaw.mock.calls[0].slice(1);

  it.each([
    ["Basic", 1],
    ["Pro", 5],
    ["Ultra", 20],
  ] as const)("scales the %s budget by %i", async (plan, multiplier) => {
    queryRaw.mockResolvedValue([{ id: 5 }]);
    await expect(reserveChatUsage(1, plan)).resolves.toBe(5);
    expect(valuesUsed()).toContain(CHAT_TOKEN_BUDGET * multiplier);
    expect(valuesUsed()).toContain(CHAT_MAX_REQUESTS * multiplier);
  });
});
