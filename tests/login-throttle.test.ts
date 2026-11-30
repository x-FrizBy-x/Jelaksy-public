import { beforeEach, describe, expect, it, vi } from "vitest";

const { deleteMany, createMany, transaction } = vi.hoisted(() => ({
  deleteMany: vi.fn((args: unknown) => ({ op: "deleteMany", args })),
  createMany: vi.fn((args: unknown) => ({ op: "createMany", args })),
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    loginAttempt: { deleteMany, createMany },
    $transaction: transaction,
  },
}));

import { LOGIN_WINDOW_MS, recordLoginFailure } from "@/lib/login-throttle";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
});

describe("recordLoginFailure", () => {
  it("purges attempts older than the window and records the email and IP keys", async () => {
    await recordLoginFailure("ada@example.com", "1.2.3.4");

    expect(deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date(Date.now() - LOGIN_WINDOW_MS) } },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ key: "email:ada@example.com" }, { key: "ip:1.2.3.4" }],
    });
    expect(transaction).toHaveBeenCalledWith([
      deleteMany.mock.results[0].value,
      createMany.mock.results[0].value,
    ]);
  });
});
