import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  setSessionCookie: vi.fn(),
  userUpdate: vi.fn(),
  userDelete: vi.fn(),
  cookieDelete: vi.fn(),
  revalidatePath: vi.fn(),
  aggregate: vi.fn(),
}));

// redirect() throws in Next; mirror that so code after it can't run.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ delete: mocks.cookieDelete }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
  setSessionCookie: mocks.setSessionCookie,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { update: mocks.userUpdate, delete: mocks.userDelete },
    chatUsage: { aggregate: mocks.aggregate },
  },
}));

import { deleteAccount, signOutOtherSessions, updateName } from "@/app/platform/settings/actions";
import { CHAT_MAX_REQUESTS, CHAT_TOKEN_BUDGET, getChatUsage } from "@/lib/rate-limit";

const user = { id: 7, name: "Ada", email: "Ada@Example.com", plan: "Basic" as const };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user);
});

describe("updateName", () => {
  it("saves a trimmed name for the signed-in user and refreshes the shell", async () => {
    const result = await updateName({}, form({ name: "  Ada Lovelace  " }));

    expect(mocks.userUpdate).toHaveBeenCalledWith({ where: { id: 7 }, data: { name: "Ada Lovelace" } });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/platform", "layout");
    expect(result).toEqual({ message: "Name saved." });
  });

  it("rejects an empty or overlong name without writing", async () => {
    expect((await updateName({}, form({ name: "   " }))).error).toBeDefined();
    expect((await updateName({}, form({ name: "x".repeat(101) }))).error).toBeDefined();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("redirects a signed-out caller without writing", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(updateName({}, form({ name: "Eve" }))).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });
});

describe("signOutOtherSessions", () => {
  it("bumps sessionVersion and re-issues this browser's cookie with the new version", async () => {
    mocks.userUpdate.mockResolvedValue({ sessionVersion: 4 });

    const result = await signOutOtherSessions();

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(7, 4);
    expect(result.message).toBeDefined();
  });

  it("redirects a signed-out caller without touching sessions", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(signOutOtherSessions()).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });
});

describe("deleteAccount", () => {
  it("deletes the account, clears the cookie and redirects when the email matches (case-insensitive)", async () => {
    await expect(deleteAccount({}, form({ confirm: "  ada@example.COM " }))).rejects.toThrow(
      "REDIRECT:/authorization?notice=account_deleted"
    );
    expect(mocks.userDelete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(mocks.cookieDelete).toHaveBeenCalledWith("session");
  });

  it("refuses when the confirmation does not match", async () => {
    const result = await deleteAccount({}, form({ confirm: "someone@else.com" }));
    expect(result.error).toBeDefined();
    expect(mocks.userDelete).not.toHaveBeenCalled();
    expect(mocks.cookieDelete).not.toHaveBeenCalled();
  });

  it("refuses when the confirmation is missing", async () => {
    expect((await deleteAccount({}, new FormData())).error).toBeDefined();
    expect(mocks.userDelete).not.toHaveBeenCalled();
  });

  it("redirects a signed-out caller without deleting anything", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(deleteAccount({}, form({ confirm: user.email }))).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.userDelete).not.toHaveBeenCalled();
  });
});

describe("getChatUsage", () => {
  it("sums the window, scales limits by plan and reports when budget frees up", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    // Oldest call 5h ago in a 6h window: frees up in 60 minutes.
    mocks.aggregate.mockResolvedValue({
      _sum: { tokens: 12_000 },
      _count: { _all: 3 },
      _min: { createdAt: new Date("2026-12-04T07:00:00Z") },
    });

    const usage = await getChatUsage(7, "Pro");

    expect(mocks.aggregate.mock.calls[0][0].where).toEqual({
      userId: 7,
      createdAt: { gt: new Date("2026-12-04T06:00:00Z") },
    });
    expect(usage).toEqual({
      tokensUsed: 12_000,
      tokenBudget: CHAT_TOKEN_BUDGET * 5,
      requests: 3,
      maxRequests: CHAT_MAX_REQUESTS * 5,
      freesInMinutes: 60,
    });
    vi.useRealTimers();
  });

  it("reports zero usage and no reset time for an empty window", async () => {
    mocks.aggregate.mockResolvedValue({ _sum: { tokens: null }, _count: { _all: 0 }, _min: { createdAt: null } });

    expect(await getChatUsage(7, "Basic")).toMatchObject({ tokensUsed: 0, requests: 0, freesInMinutes: null });
  });
});
