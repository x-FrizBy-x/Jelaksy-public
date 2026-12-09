import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  KnownRequestError: class KnownRequestError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  },
  accountFind: vi.fn(),
  accountCreate: vi.fn(),
  userFind: vi.fn(),
  userCreate: vi.fn(),
  userUpdateMany: vi.fn(),
  transaction: vi.fn(),
  tokenDeleteMany: vi.fn(),
  resetTokenDeleteMany: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/app/generated/prisma/client", () => ({
  Prisma: { PrismaClientKnownRequestError: mocks.KnownRequestError },
}));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "http://app.test" }) }));
vi.mock("@/lib/prisma", () => {
  const prisma = {
    $transaction: mocks.transaction,
    oAuthAccount: { findUnique: mocks.accountFind, create: mocks.accountCreate },
    emailVerificationToken: { deleteMany: mocks.tokenDeleteMany },
    passwordResetToken: { deleteMany: mocks.resetTokenDeleteMany },
    user: {
      findUnique: mocks.userFind,
      create: mocks.userCreate,
      updateMany: mocks.userUpdateMany,
    },
  };
  return { prisma };
});

import { findOrCreateOAuthUser, isOAuthProvider, sendProviderLinkedNotice } from "@/lib/oauth";

const profile = {
  providerAccountId: "g-1",
  email: "ann@example.com",
  emailVerified: true,
  name: "Ann",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.accountFind.mockResolvedValue(null);
  // Interactive transactions run against the same mocked client.
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn((await import("@/lib/prisma")).prisma)
  );
  mocks.userUpdateMany.mockResolvedValue({ count: 1 });
});

describe("isOAuthProvider", () => {
  it("accepts only google and github", () => {
    expect(isOAuthProvider("google")).toBe(true);
    expect(isOAuthProvider("github")).toBe(true);
    expect(isOAuthProvider("apple")).toBe(false);
  });
});

describe("findOrCreateOAuthUser", () => {
  it("returns the user of an existing link without touching accounts", async () => {
    mocks.accountFind.mockResolvedValue({ userId: 3 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 3, notifyEmail: null });
    expect(mocks.userFind).not.toHaveBeenCalled();
  });

  it("refuses a new login when the provider email is not verified", async () => {
    const result = await findOrCreateOAuthUser("github", { ...profile, emailVerified: false });

    expect(result).toBeNull();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("creates a verified account with no password for a new email", async () => {
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockResolvedValue({ id: 9 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 9, notifyEmail: null });

    const { data } = mocks.userCreate.mock.calls[0][0];

    expect(data.emailVerified).toBeInstanceOf(Date);
    expect(data.passwordHash).toBeUndefined();
    expect(data.oauthAccounts.create).toEqual({ provider: "google", providerAccountId: "g-1" });
  });

  it("links to a verified existing account and keeps its password", async () => {
    mocks.userFind.mockResolvedValue({ id: 4, emailVerified: new Date() });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 4, notifyEmail: "ann@example.com" });

    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
    expect(mocks.accountCreate).toHaveBeenCalledWith({
      data: { userId: 4, provider: "google", providerAccountId: "g-1" },
    });
  });

  it("drops the password when taking over an unverified password account", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 5, notifyEmail: null });

    const { where, data } = mocks.userUpdateMany.mock.calls[0][0];

    // Only while the account is still unverified.
    expect(where).toEqual({ id: 5, emailVerified: null });
    expect(data.passwordHash).toBeNull();
    expect(data.emailVerified).toBeInstanceOf(Date);
    // Whoever registered first loses their sessions, verify and reset links.
    expect(data.sessionVersion).toEqual({ increment: 1 });
    expect(mocks.tokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 5 } });
    expect(mocks.resetTokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 5 } });
  });

  it("updates the user before deleting tokens, the lock order verify and reset use", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });

    await findOrCreateOAuthUser("google", profile);

    const updatedAt = mocks.userUpdateMany.mock.invocationCallOrder[0];
    expect(updatedAt).toBeLessThan(mocks.tokenDeleteMany.mock.invocationCallOrder[0]);
    expect(updatedAt).toBeLessThan(mocks.resetTokenDeleteMany.mock.invocationCallOrder[0]);
  });

  it("leaves a verified account's sessions and links alone", async () => {
    mocks.userFind.mockResolvedValue({ id: 4, emailVerified: new Date() });

    await findOrCreateOAuthUser("google", profile);

    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
    expect(mocks.tokenDeleteMany).not.toHaveBeenCalled();
    expect(mocks.resetTokenDeleteMany).not.toHaveBeenCalled();
  });

  it("only links the provider if the account was verified after the lookup", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 5, notifyEmail: "ann@example.com" });

    expect(mocks.accountCreate).toHaveBeenCalledWith({
      data: { userId: 5, provider: "google", providerAccountId: "g-1" },
    });
    expect(mocks.tokenDeleteMany).not.toHaveBeenCalled();
    expect(mocks.resetTokenDeleteMany).not.toHaveBeenCalled();
  });

  it("signs in through the link a parallel callback just created", async () => {
    // First pass: no link, no user; the create loses the race.
    mocks.accountFind.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 7 });
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 7, notifyEmail: null });
    expect(mocks.userCreate).toHaveBeenCalledTimes(1);
  });

  it("links to an account a parallel registration just created", async () => {
    mocks.userFind
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 8, emailVerified: null });
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({ userId: 8, notifyEmail: null });
    // The retry takes the normal takeover path for an unverified account.
    expect(mocks.accountCreate).toHaveBeenCalledWith({
      data: { userId: 8, provider: "google", providerAccountId: "g-1" },
    });
    expect(mocks.userUpdateMany.mock.calls[0][0].where).toEqual({ id: 8, emailVerified: null });
  });

  it("retries only once", async () => {
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));

    await expect(findOrCreateOAuthUser("google", profile)).rejects.toThrow("P2002");
    expect(mocks.userCreate).toHaveBeenCalledTimes(2);
  });

  it("does not retry other database errors", async () => {
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2034"));

    await expect(findOrCreateOAuthUser("google", profile)).rejects.toThrow("P2034");
    expect(mocks.userCreate).toHaveBeenCalledTimes(1);
  });
});

describe("sendProviderLinkedNotice", () => {
  it("tells the owner which provider was added and how to remove it", async () => {
    await sendProviderLinkedNotice("github", "ann@example.com");

    const { to, subject, text, html } = mocks.sendEmail.mock.calls[0][0];
    expect(to).toBe("ann@example.com");
    expect(subject).toContain("GitHub sign-in was added");
    expect(text).toContain("http://app.test/platform/settings");
    expect(text).toContain("http://app.test/authorization/forgot-password");
    expect(html).toContain('href="http://app.test/platform/settings"');
  });
});
