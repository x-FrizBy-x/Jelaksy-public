import { createHash } from "node:crypto";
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
  accountUpdate: vi.fn(),
  userFind: vi.fn(),
  linkedUserFind: vi.fn(),
  userFindOrThrow: vi.fn(),
  userCreate: vi.fn(),
  userUpdateMany: vi.fn(),
  transaction: vi.fn(),
  queryRaw: vi.fn(),
  tokenDeleteMany: vi.fn(),
  resetTokenDeleteMany: vi.fn(),
  requestFindFirst: vi.fn(),
  requestCount: vi.fn(),
  requestFindUnique: vi.fn(),
  requestDeleteMany: vi.fn(),
  requestUpdateMany: vi.fn(),
  requestCreate: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/app/generated/prisma/client", () => ({
  Prisma: { PrismaClientKnownRequestError: mocks.KnownRequestError },
}));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail: mocks.sendEmail,
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "http://app.test" }) }));
vi.mock("@/lib/prisma", () => {
  const prisma = {
    $transaction: mocks.transaction,
    $queryRaw: mocks.queryRaw,
    oAuthAccount: {
      findUnique: mocks.accountFind,
      create: mocks.accountCreate,
      update: mocks.accountUpdate,
    },
    emailVerificationToken: { deleteMany: mocks.tokenDeleteMany },
    passwordResetToken: { deleteMany: mocks.resetTokenDeleteMany },
    oAuthLinkRequest: {
      findFirst: mocks.requestFindFirst,
      count: mocks.requestCount,
      findUnique: mocks.requestFindUnique,
      deleteMany: mocks.requestDeleteMany,
      updateMany: mocks.requestUpdateMany,
      create: mocks.requestCreate,
    },
    user: {
      findUnique: mocks.userFind,
      findFirst: mocks.linkedUserFind,
      findUniqueOrThrow: mocks.userFindOrThrow,
      create: mocks.userCreate,
      updateMany: mocks.userUpdateMany,
    },
  };
  return { prisma };
});

import {
  LINK_REQUEST_DAILY_WINDOW_MS,
  LINK_REQUEST_TTL_MS,
  MAX_LINK_REQUESTS_PER_DAY,
  MAX_PENDING_LINK_REQUESTS,
  confirmOAuthLink,
  findOAuthLinkTarget,
  findOrCreateOAuthUser,
  isOAuthProvider,
  requestOAuthLink,
} from "@/lib/oauth";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

const profile = {
  providerAccountId: "g-1",
  email: "ann@example.com",
  emailVerified: true,
  name: "Ann",
  handle: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.accountFind.mockResolvedValue(null);
  // Interactive transactions run against the same mocked client.
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn((await import("@/lib/prisma")).prisma)
  );
  mocks.linkedUserFind.mockResolvedValue(null);
  mocks.userUpdateMany.mockResolvedValue({ count: 1 });
  // The version the takeover's increment left.
  mocks.userFindOrThrow.mockResolvedValue({ sessionVersion: 2 });
  // The locked user row exists.
  mocks.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  mocks.requestDeleteMany.mockResolvedValue({ count: 1 });
  mocks.requestUpdateMany.mockResolvedValue({ count: 0 });
  mocks.requestCount.mockResolvedValue(0);
});

describe("isOAuthProvider", () => {
  it("accepts only google and github", () => {
    expect(isOAuthProvider("google")).toBe(true);
    expect(isOAuthProvider("github")).toBe(true);
    expect(isOAuthProvider("apple")).toBe(false);
  });
});

describe("findOrCreateOAuthUser", () => {
  it("signs in through an existing link without touching accounts", async () => {
    mocks.linkedUserFind.mockResolvedValue({ id: 3, sessionVersion: 6 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "signed_in",
      userId: 3,
      sessionVersion: 6,
    });
    expect(mocks.userFind).not.toHaveBeenCalled();
  });

  it("reads the link and sessionVersion in one statement", async () => {
    // A reset removing the link and bumping the version can't fall between
    // two reads.
    mocks.linkedUserFind.mockResolvedValue({ id: 3, sessionVersion: 6 });

    await findOrCreateOAuthUser("google", profile);

    expect(mocks.linkedUserFind).toHaveBeenCalledWith({
      where: { oauthAccounts: { some: { provider: "google", providerAccountId: "g-1" } } },
      select: { id: true, sessionVersion: true },
    });
    expect(mocks.accountFind).not.toHaveBeenCalled();
  });

  it("refuses a new login when the provider email is not verified", async () => {
    const result = await findOrCreateOAuthUser("github", { ...profile, emailVerified: false });

    expect(result).toEqual({ kind: "email_unverified" });
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("creates a verified account with no password for a new email", async () => {
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockResolvedValue({ id: 9, sessionVersion: 0 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "signed_in",
      userId: 9,
      sessionVersion: 0,
    });

    const { data } = mocks.userCreate.mock.calls[0][0];

    expect(data.emailVerified).toBeInstanceOf(Date);
    expect(data.passwordHash).toBeUndefined();
    // Never approved from an inbox, so a password reset removes it.
    expect(data.oauthAccounts.create).toEqual({
      provider: "google",
      providerAccountId: "g-1",
      inboxConfirmed: false,
    });
  });

  it("asks a verified account's owner to confirm instead of linking", async () => {
    mocks.userFind.mockResolvedValue({ id: 4, emailVerified: new Date() });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "confirm_link",
      userId: 4,
      email: "ann@example.com",
    });

    expect(mocks.accountCreate).not.toHaveBeenCalled();
    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
    expect(mocks.tokenDeleteMany).not.toHaveBeenCalled();
    expect(mocks.resetTokenDeleteMany).not.toHaveBeenCalled();
  });

  it("takes over an unverified password account, dropping its password and links", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "signed_in",
      userId: 5,
      sessionVersion: 2,
    });
    // Read after the increment, inside the transaction that holds the row.
    expect(mocks.userFindOrThrow.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.userUpdateMany.mock.invocationCallOrder[0]
    );

    const { where, data } = mocks.userUpdateMany.mock.calls[0][0];

    // Only while the account is still unverified.
    expect(where).toEqual({ id: 5, emailVerified: null });
    expect(data.passwordHash).toBeNull();
    expect(data.emailVerified).toBeInstanceOf(Date);
    // Whoever registered first loses their sessions, verify and reset links.
    expect(data.sessionVersion).toEqual({ increment: 1 });
    expect(mocks.accountCreate).toHaveBeenCalledWith({
      data: { userId: 5, provider: "google", providerAccountId: "g-1", inboxConfirmed: false },
    });
    expect(mocks.tokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 5 } });
    expect(mocks.resetTokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 5 } });
  });

  it("updates the user before touching links and tokens, the lock order verify and reset use", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });

    await findOrCreateOAuthUser("google", profile);

    const updatedAt = mocks.userUpdateMany.mock.invocationCallOrder[0];
    expect(updatedAt).toBeLessThan(mocks.accountCreate.mock.invocationCallOrder[0]);
    expect(updatedAt).toBeLessThan(mocks.tokenDeleteMany.mock.invocationCallOrder[0]);
    expect(updatedAt).toBeLessThan(mocks.resetTokenDeleteMany.mock.invocationCallOrder[0]);
  });

  it("asks for confirmation if the account was verified after the lookup", async () => {
    mocks.userFind.mockResolvedValue({ id: 5, emailVerified: null });
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "confirm_link",
      userId: 5,
      email: "ann@example.com",
    });

    expect(mocks.accountCreate).not.toHaveBeenCalled();
    expect(mocks.tokenDeleteMany).not.toHaveBeenCalled();
    expect(mocks.resetTokenDeleteMany).not.toHaveBeenCalled();
  });

  it("signs in through the link a parallel callback just created", async () => {
    // First pass: no link, no user; the create loses the race.
    mocks.linkedUserFind
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 7, sessionVersion: 0 });
    mocks.userFind.mockResolvedValue(null);
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "signed_in",
      userId: 7,
      sessionVersion: 0,
    });
    expect(mocks.userCreate).toHaveBeenCalledTimes(1);
  });

  it("takes over an account a parallel registration just created", async () => {
    mocks.userFind
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 8, emailVerified: null });
    mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));

    expect(await findOrCreateOAuthUser("google", profile)).toEqual({
      kind: "signed_in",
      userId: 8,
      sessionVersion: 2,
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

describe("requestOAuthLink", () => {
  const owner = { userId: 4, email: "ann@example.com" };
  const account = { providerAccountId: "gh-1", handle: "ann-codes" };
  const thisAccount = { userId: 4, provider: "github", providerAccountId: "gh-1" };

  it("stores only hashes, names the account and emails the link", async () => {
    await requestOAuthLink("github", account, owner, "browser-hash");

    const { data } = mocks.requestCreate.mock.calls[0][0];
    const { to, subject, text, html } = mocks.sendEmail.mock.calls[0][0];
    const token = /token=([0-9a-f]+)/.exec(text)?.[1];

    expect(to).toBe("ann@example.com");
    expect(subject).toContain("GitHub");
    expect(text).toContain('GitHub account "ann-codes"');
    expect(text).toContain("same browser");
    expect(html).toContain("ann-codes");
    expect(text).toContain("http://app.test/authorization/link-provider?token=");
    expect(token).toHaveLength(64);
    expect(data).toMatchObject({ ...thisAccount, providerHandle: "ann-codes", browserHash: "browser-hash" });
    expect(data.tokenHash).toBe(sha256(token!));
    expect(data.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(LINK_REQUEST_TTL_MS);
  });

  it("escapes the provider handle in the HTML email", async () => {
    await requestOAuthLink("github", { ...account, handle: "<b>x</b>" }, owner, "browser-hash");

    expect(mocks.sendEmail.mock.calls[0][0].html).not.toContain("<b>x</b>");
  });

  it("voids and rate-limits only this provider account's older requests", async () => {
    await requestOAuthLink("github", account, owner, "browser-hash");

    const { where, data } = mocks.requestUpdateMany.mock.calls[0][0];
    expect(where).toMatchObject({ ...thisAccount, expiresAt: { gt: expect.any(Date) } });
    expect(data.expiresAt.getTime()).toBeLessThan(Date.now());
    expect(mocks.requestFindFirst.mock.calls[0][0].where).toMatchObject(thisAccount);
  });

  it("keeps replaced requests for the daily count and deletes only rows older than a day", async () => {
    await requestOAuthLink("github", account, owner, "browser-hash");

    expect(mocks.requestDeleteMany).toHaveBeenCalledTimes(1);
    const { where } = mocks.requestDeleteMany.mock.calls[0][0];
    expect(where.userId).toBe(4);
    expect(Date.now() - where.createdAt.lte.getTime()).toBeGreaterThanOrEqual(LINK_REQUEST_DAILY_WINDOW_MS);
  });

  it("sends nothing once the user has had the daily maximum", async () => {
    mocks.requestCount.mockImplementation(({ where }) =>
      Promise.resolve(where.NOT ? 0 : MAX_LINK_REQUESTS_PER_DAY)
    );

    await requestOAuthLink("github", account, owner, "browser-hash");

    const daily = mocks.requestCount.mock.calls.find(([arg]) => !arg.where.NOT)![0].where;
    expect(daily.userId).toBe(4);
    expect(Date.now() - daily.createdAt.gt.getTime()).toBeGreaterThanOrEqual(LINK_REQUEST_DAILY_WINDOW_MS);
    expect(mocks.requestCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("locks the user row (NO KEY UPDATE) before the checks", async () => {
    await requestOAuthLink("github", account, owner, "browser-hash");

    const [sql, userId] = mocks.queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(4);
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestFindFirst.mock.invocationCallOrder[0]
    );
  });

  it("sends nothing inside the cooldown", async () => {
    mocks.requestFindFirst.mockResolvedValue({ id: 1 });

    await requestOAuthLink("github", account, owner, "browser-hash");

    expect(mocks.requestCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing once other accounts have the maximum pending", async () => {
    mocks.requestCount.mockResolvedValue(MAX_PENDING_LINK_REQUESTS);

    await requestOAuthLink("github", account, owner, "browser-hash");

    expect(mocks.requestCount.mock.calls.find(([arg]) => arg.where.NOT)![0].where.NOT).toEqual({
      provider: "github",
      providerAccountId: "gh-1",
    });
    expect(mocks.requestCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing when the account was deleted meanwhile", async () => {
    mocks.queryRaw.mockResolvedValue([]);

    await requestOAuthLink("github", account, owner, "browser-hash");

    expect(mocks.requestCreate).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});

describe("findOAuthLinkTarget", () => {
  const live = (overrides: Record<string, unknown> = {}) => ({
    provider: "github",
    providerHandle: "ann-codes",
    browserHash: sha256("nonce"),
    expiresAt: new Date(Date.now() + 60_000),
    user: { email: "ann@example.com" },
    ...overrides,
  });

  it("returns the provider, handle and masked email in the right browser without using it up", async () => {
    mocks.requestFindUnique.mockResolvedValue(live());

    const target = await findOAuthLinkTarget("tok", "nonce");

    expect(target).toMatchObject({ status: "ok", label: "GitHub", handle: "ann-codes" });
    expect(target?.status === "ok" && target.maskedEmail).not.toContain("ann@");
    expect(mocks.requestFindUnique.mock.calls[0][0].where).toEqual({ tokenHash: sha256("tok") });
    expect(mocks.requestDeleteMany).not.toHaveBeenCalled();
  });

  it("reports another browser, or one with no cookie, without details", async () => {
    mocks.requestFindUnique.mockResolvedValue(live());

    expect(await findOAuthLinkTarget("tok", "other")).toEqual({ status: "wrong_browser", label: "GitHub" });
    expect(await findOAuthLinkTarget("tok", undefined)).toEqual({ status: "wrong_browser", label: "GitHub" });
  });

  it("returns null for an unknown or expired link", async () => {
    mocks.requestFindUnique.mockResolvedValue(null);
    expect(await findOAuthLinkTarget("tok", "nonce")).toBeNull();

    mocks.requestFindUnique.mockResolvedValue(live({ expiresAt: new Date(Date.now() - 1) }));
    expect(await findOAuthLinkTarget("tok", "nonce")).toBeNull();
  });
});

describe("confirmOAuthLink", () => {
  const record = (overrides: Record<string, unknown> = {}) => ({
    id: 11,
    userId: 4,
    provider: "github",
    providerAccountId: "gh-1",
    browserHash: sha256("nonce"),
    expiresAt: new Date(Date.now() + 60_000),
    ...overrides,
  });

  it("uses the token up and links the provider account", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({ status: "linked", provider: "github" });

    expect(mocks.requestDeleteMany).toHaveBeenCalledWith({ where: { id: 11 } });
    expect(mocks.accountCreate).toHaveBeenCalledWith({
      data: { userId: 4, provider: "github", providerAccountId: "gh-1", inboxConfirmed: true },
    });
  });

  it("refuses another browser without using the token up", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());

    expect(await confirmOAuthLink("tok", "other")).toEqual({ status: "wrong_browser" });
    expect(await confirmOAuthLink("tok", undefined)).toEqual({ status: "wrong_browser" });
    expect(mocks.requestDeleteMany).not.toHaveBeenCalled();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.accountCreate).not.toHaveBeenCalled();
  });

  it("locks the user row before using up the token", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());

    await confirmOAuthLink("tok", "nonce");

    const [sql, userId] = mocks.queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(4);
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestDeleteMany.mock.invocationCallOrder[0]
    );
  });

  it("rejects an unknown token", async () => {
    mocks.requestFindUnique.mockResolvedValue(null);

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({ status: "invalid" });
    expect(mocks.accountCreate).not.toHaveBeenCalled();
  });

  it("rejects and removes an expired token without locking", async () => {
    mocks.requestFindUnique.mockResolvedValue(record({ expiresAt: new Date(Date.now() - 1) }));

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({ status: "invalid" });
    expect(mocks.requestDeleteMany).toHaveBeenCalledWith({ where: { id: 11 } });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.accountCreate).not.toHaveBeenCalled();
  });

  it("loses to a concurrent use of the same token", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());
    mocks.requestDeleteMany.mockResolvedValue({ count: 0 });

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({ status: "invalid" });
    expect(mocks.accountCreate).not.toHaveBeenCalled();
  });

  it("marks an existing link to this user as inbox-confirmed", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());
    mocks.accountFind.mockResolvedValue({ userId: 4 });

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({ status: "linked", provider: "github" });
    expect(mocks.accountCreate).not.toHaveBeenCalled();
    expect(mocks.accountUpdate).toHaveBeenCalledWith({
      where: { provider_providerAccountId: { provider: "github", providerAccountId: "gh-1" } },
      data: { inboxConfirmed: true },
    });
  });

  it("never moves a provider account that another user has linked", async () => {
    mocks.requestFindUnique.mockResolvedValue(record());
    mocks.accountFind.mockResolvedValue({ userId: 99 });

    expect(await confirmOAuthLink("tok", "nonce")).toEqual({
      status: "linked_elsewhere",
      provider: "github",
    });
    expect(mocks.accountCreate).not.toHaveBeenCalled();
    expect(mocks.accountUpdate).not.toHaveBeenCalled();
  });
});
