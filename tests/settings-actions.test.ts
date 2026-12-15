import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  setSessionCookie: vi.fn(),
  userUpdate: vi.fn(),
  userUpdateMany: vi.fn(),
  userDeleteMany: vi.fn(),
  cookieDelete: vi.fn(),
  revalidatePath: vi.fn(),
  aggregate: vi.fn(),
  userFindUnique: vi.fn(),
  oauthDeleteMany: vi.fn(),
  linkRequestDeleteMany: vi.fn(),
  queryRaw: vi.fn(),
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
vi.mock("@/lib/prisma", () => {
  const prisma = {
    user: {
      update: mocks.userUpdate,
      updateMany: mocks.userUpdateMany,
      deleteMany: mocks.userDeleteMany, findUnique: mocks.userFindUnique,
    },
    oAuthAccount: { deleteMany: mocks.oauthDeleteMany },
    oAuthLinkRequest: { deleteMany: mocks.linkRequestDeleteMany },
    chatUsage: { aggregate: mocks.aggregate },
    $queryRaw: mocks.queryRaw,
    // Interactive transactions run against the same mocked client.
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});

import {
  deleteAccount,
  signOutOtherSessions,
  unlinkProvider,
  updateName,
} from "@/app/platform/settings/actions";
import { CHAT_MAX_REQUESTS, CHAT_TOKEN_BUDGET, getChatUsage } from "@/lib/rate-limit";

const user = {
  id: 7,
  name: "Ada",
  email: "Ada@Example.com",
  plan: "Basic" as const,
  sessionVersion: 3,
};

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user);
  mocks.userDeleteMany.mockResolvedValue({ count: 1 });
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
    mocks.userUpdateMany.mockResolvedValue({ count: 1 });

    const result = await signOutOtherSessions();

    // Only while this session's version is still current.
    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { id: 7, sessionVersion: 3 },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(7, 4);
    expect(result.message).toBeDefined();
  });

  it("signs out instead of re-issuing a cookie if a reset revoked the session meanwhile", async () => {
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    await expect(signOutOtherSessions()).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("redirects a signed-out caller without touching sessions", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(signOutOtherSessions()).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });
});

describe("unlinkProvider", () => {
  const accountWith = (passwordHash: string | null, ...providers: string[]) =>
    mocks.userFindUnique.mockResolvedValue({
      passwordHash,
      sessionVersion: 3,
      oauthAccounts: providers.map((provider) => ({ provider })),
    });

  beforeEach(() => {
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.userUpdate.mockResolvedValue({ sessionVersion: 4 });
    mocks.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  });

  it("removes the provider, signs out other sessions and keeps this browser signed in", async () => {
    accountWith("hash", "google");

    const result = await unlinkProvider({}, form({ provider: "google" }));

    expect(result).toEqual({ message: "Google removed. Every other device was signed out." });
    expect(mocks.oauthDeleteMany).toHaveBeenCalledWith({ where: { userId: 7, provider: "google" } });
    // A pending confirmation can't bring it back.
    expect(mocks.linkRequestDeleteMany).toHaveBeenCalledWith({ where: { userId: 7, provider: "google" } });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(7, 4);
  });

  it("signs out instead of unlinking if a reset revoked the session meanwhile", async () => {
    accountWith("hash", "google");
    // The version a reset left, read under the row lock.
    mocks.userFindUnique.mockResolvedValue({
      passwordHash: "hash",
      sessionVersion: 4,
      oauthAccounts: [{ provider: "google" }],
    });

    await expect(unlinkProvider({}, form({ provider: "google" }))).rejects.toThrow(
      "REDIRECT:/authorization"
    );
    expect(mocks.oauthDeleteMany).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("locks the user row before reading the sign-in methods", async () => {
    accountWith("hash", "google");

    await unlinkProvider({}, form({ provider: "google" }));

    const [sql, userId] = mocks.queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(7);
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.userFindUnique.mock.invocationCallOrder[0]
    );
  });

  it("allows removing one provider when another is left", async () => {
    accountWith(null, "google", "github");

    const result = await unlinkProvider({}, form({ provider: "github" }));

    expect(result.message).toContain("GitHub removed");
    expect(mocks.oauthDeleteMany).toHaveBeenCalled();
  });

  it("refuses to remove the only sign-in method", async () => {
    accountWith(null, "google");

    const result = await unlinkProvider({}, form({ provider: "google" }));

    expect(result.error).toContain("only way to sign in");
    expect(mocks.oauthDeleteMany).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("counts two links from the same provider as one method", async () => {
    // Two GitHub accounts that held the same verified email; both rows would go.
    accountWith(null, "github", "github");

    const result = await unlinkProvider({}, form({ provider: "github" }));

    expect(result.error).toContain("only way to sign in");
    expect(mocks.oauthDeleteMany).not.toHaveBeenCalled();
  });

  it("refuses a provider that isn't connected", async () => {
    accountWith("hash", "github");

    const result = await unlinkProvider({}, form({ provider: "google" }));

    expect(result.error).toContain("isn't connected");
    expect(mocks.oauthDeleteMany).not.toHaveBeenCalled();
  });

  it("rejects an unknown provider without touching the database", async () => {
    const result = await unlinkProvider({}, form({ provider: "apple" }));

    expect(result.error).toBe("Unknown sign-in method.");
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("redirects a signed-out caller without touching anything", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    await expect(unlinkProvider({}, form({ provider: "google" }))).rejects.toThrow(
      "REDIRECT:/authorization"
    );
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });
});

describe("deleteAccount", () => {
  it("deletes the account, clears the cookie and redirects when the email matches (case-insensitive)", async () => {
    await expect(deleteAccount({}, form({ confirm: "  ada@example.COM " }))).rejects.toThrow(
      "REDIRECT:/authorization?notice=account_deleted"
    );
    expect(mocks.userDeleteMany).toHaveBeenCalledWith({ where: { id: 7, sessionVersion: 3 } });
    expect(mocks.cookieDelete).toHaveBeenCalledWith("session");
  });

  it("refuses when the confirmation does not match", async () => {
    const result = await deleteAccount({}, form({ confirm: "someone@else.com" }));
    expect(result.error).toBeDefined();
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
    expect(mocks.cookieDelete).not.toHaveBeenCalled();
  });

  it("refuses when the confirmation is missing", async () => {
    expect((await deleteAccount({}, new FormData())).error).toBeDefined();
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
  });

  it("signs out without deleting when a reset revoked the session after it was read", async () => {
    mocks.userDeleteMany.mockResolvedValue({ count: 0 });
    await expect(deleteAccount({}, form({ confirm: user.email }))).rejects.toThrow(/^REDIRECT:\/authorization$/);
    expect(mocks.userDeleteMany).toHaveBeenCalledWith({ where: { id: 7, sessionVersion: 3 } });
    expect(mocks.cookieDelete).toHaveBeenCalledWith("session");
  });

  it("redirects a signed-out caller without deleting anything", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(deleteAccount({}, form({ confirm: user.email }))).rejects.toThrow("REDIRECT:/authorization");
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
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
