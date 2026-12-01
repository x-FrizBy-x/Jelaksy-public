import { beforeEach, describe, expect, it, vi } from "vitest";

const { deleteMany, createMany, create, count, transaction } = vi.hoisted(() => ({
  deleteMany: vi.fn((args: unknown) => ({ op: "deleteMany", args })),
  createMany: vi.fn((args: unknown) => ({ op: "createMany", args })),
  create: vi.fn(),
  count: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    loginAttempt: { deleteMany, createMany, create, count },
    $transaction: transaction,
  },
}));

import {
  LOGIN_WINDOW_MS,
  claimOnce,
  isThrottled,
  recordAttempt,
  recordLoginFailure,
} from "@/lib/login-throttle";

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

describe("scoped buckets", () => {
  it.each(["register", "resend", "reset"] as const)(
    "keeps %s attempts out of the login keys",
    async (scope) => {
      await recordAttempt(scope, "ada@example.com", "1.2.3.4");

      expect(createMany).toHaveBeenCalledWith({
        data: [{ key: `${scope}:email:ada@example.com` }, { key: `${scope}:ip:1.2.3.4` }],
      });
    }
  );

  it("throttles at the per-email limit", async () => {
    count.mockResolvedValueOnce(5).mockResolvedValueOnce(0);

    expect(await isThrottled("reset", "ada@example.com", "1.2.3.4")).toBe(true);
    expect(count.mock.calls.map(([args]) => args.where.key)).toEqual([
      "reset:email:ada@example.com",
      "reset:ip:1.2.3.4",
    ]);
  });

  it("allows attempts under both limits", async () => {
    count.mockResolvedValue(4);

    expect(await isThrottled("register", "ada@example.com", "1.2.3.4")).toBe(false);
  });
});

describe("claimOnce", () => {
  it("claims a free key and refuses one already claimed in the window", async () => {
    count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    expect(await claimOnce("notice:email:a")).toBe(true);
    expect(create).toHaveBeenCalledWith({ data: { key: "notice:email:a" } });

    expect(await claimOnce("notice:email:a")).toBe(false);
    expect(create).toHaveBeenCalledOnce();
  });
});
