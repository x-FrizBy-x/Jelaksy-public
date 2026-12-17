import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  passwordResetToken: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
  emailVerificationToken: { deleteMany: vi.fn() },
  user: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  oAuthLinkRequest: { deleteMany: vi.fn() },
  oAuthAccount: { deleteMany: vi.fn() },
}));
const sendEmail = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "http://app.test" }) }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import {
  RESET_TTL_MS,
  completePasswordReset,
  handlePasswordResetRequest,
  findPasswordResetTarget,
  sendPasswordResetEmail,
} from "@/lib/password-reset";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const user = { id: 7, email: "a@b.co", name: "Ann" };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === "function" ? arg(db) : Promise.resolve([])
  );
  db.passwordResetToken.deleteMany.mockResolvedValue({ count: 1 });
  db.oAuthAccount.deleteMany.mockResolvedValue({ count: 0 });
  // The locked user row exists.
  db.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
});

describe("sendPasswordResetEmail", () => {
  it("stores only the hash, voids older links and expires in an hour", async () => {
    await sendPasswordResetEmail(user);

    const { data } = db.passwordResetToken.create.mock.calls[0][0];
    const { text, to } = sendEmail.mock.calls[0][0];
    const token = /token=([0-9a-f]+)/.exec(text)?.[1];

    expect(to).toBe("a@b.co");
    expect(text).toContain("http://app.test/authorization/reset-password?token=");
    expect(data.tokenHash).toBe(sha256(token!));
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(data.expiresAt.getTime() - Date.now()).toBeGreaterThan(RESET_TTL_MS - 5000);
    expect(data.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(RESET_TTL_MS);
  });

  it("locks the user row (NO KEY UPDATE) before replacing tokens, so parallel sends run one at a time", async () => {
    await sendPasswordResetEmail(user);

    const [sql, userId] = db.$queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(7);
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.passwordResetToken.deleteMany.mock.invocationCallOrder[0]
    );
  });

  it("writes and sends nothing when the account was deleted meanwhile", async () => {
    db.$queryRaw.mockResolvedValue([]);

    await sendPasswordResetEmail(user);

    expect(db.passwordResetToken.deleteMany).not.toHaveBeenCalled();
    expect(db.passwordResetToken.create).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("handlePasswordResetRequest", () => {
  it("sends nothing for an unknown address", async () => {
    db.user.findUnique.mockResolvedValue(null);

    await handlePasswordResetRequest("x@b.co");

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing inside the cooldown", async () => {
    db.user.findUnique.mockResolvedValue(user);
    db.passwordResetToken.findFirst.mockResolvedValue({ id: 1 });

    await handlePasswordResetRequest("a@b.co");

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends a link otherwise", async () => {
    db.user.findUnique.mockResolvedValue(user);
    db.passwordResetToken.findFirst.mockResolvedValue(null);

    await handlePasswordResetRequest("a@b.co");

    expect(sendEmail).toHaveBeenCalledOnce();
  });
});

describe("findPasswordResetTarget", () => {
  const user = { email: "annabel@example.com" };

  it("returns the masked email for a live token and null for unknown or expired ones", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue({ expiresAt: new Date(Date.now() + 60_000), user });
    expect(await findPasswordResetTarget("good")).toEqual({ maskedEmail: "a•••l@example.com" });

    db.passwordResetToken.findUnique.mockResolvedValue({ expiresAt: new Date(Date.now() - 1), user });
    expect(await findPasswordResetTarget("old")).toBeNull();

    db.passwordResetToken.findUnique.mockResolvedValue(null);
    expect(await findPasswordResetTarget("nope")).toBeNull();
  });
});

describe("completePasswordReset", () => {
  const record = (overrides = {}) => ({
    id: 1,
    userId: 7,
    expiresAt: new Date(Date.now() + 60_000),
    user: { email: "a@b.co" },
    ...overrides,
  });

  it("returns null for an unknown token", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(null);

    expect(await completePasswordReset("nope", "hash")).toBeNull();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("rejects and removes an expired token", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record({ expiresAt: new Date(Date.now() - 1) }));

    expect(await completePasswordReset("old", "hash")).toBeNull();
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("loses to a concurrent use of the same token", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record());
    db.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });

    expect(await completePasswordReset("good", "hash")).toBeNull();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("sets the password, ends sessions, verifies the email and voids every link", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record());
    db.user.update.mockResolvedValue({ sessionVersion: 3 });

    expect(await completePasswordReset("good", "hash")).toEqual({
      userId: 7,
      email: "a@b.co",
      removedProviderLinks: 0,
    });
    expect(db.passwordResetToken.findUnique.mock.calls[0][0].where).toEqual({
      tokenHash: sha256("good"),
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { passwordHash: "hash", sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 7, emailVerified: null },
      data: { emailVerified: expect.any(Date) },
    });
    expect(db.emailVerificationToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(db.oAuthLinkRequest.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
  });

  it("removes Google/GitHub links the owner never approved from their inbox", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record());
    db.user.update.mockResolvedValue({ sessionVersion: 3 });
    db.oAuthAccount.deleteMany.mockResolvedValue({ count: 2 });

    expect(await completePasswordReset("good", "hash")).toMatchObject({ removedProviderLinks: 2 });
    expect(db.oAuthAccount.deleteMany).toHaveBeenCalledWith({
      where: { userId: 7, inboxConfirmed: false },
    });
    // Under the user row lock, like the rest of the reset.
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.oAuthAccount.deleteMany.mock.invocationCallOrder[0]
    );
  });

  it("keeps links when the token is invalid", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(null);

    expect(await completePasswordReset("bad", "hash")).toBeNull();
    expect(db.oAuthAccount.deleteMany).not.toHaveBeenCalled();
  });
  it("locks the user row before using up the token", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record());
    db.user.update.mockResolvedValue({ sessionVersion: 3 });

    await completePasswordReset("good", "hash");

    const [sql, userId] = db.$queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(7);
    // Same order as the OAuth takeover (user row, then tokens), so they can't deadlock.
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.passwordResetToken.deleteMany.mock.invocationCallOrder[0]
    );
  });

  it("does not lock the user for an expired token", async () => {
    db.passwordResetToken.findUnique.mockResolvedValue(record({ expiresAt: new Date(Date.now() - 1) }));

    await completePasswordReset("good", "hash");

    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
