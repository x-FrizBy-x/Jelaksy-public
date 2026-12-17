import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  emailVerificationToken: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
  passwordResetToken: { deleteMany: vi.fn() },
  user: { update: vi.fn(), updateMany: vi.fn() },
  oAuthLinkRequest: { deleteMany: vi.fn() },
}));
const sendEmail = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "http://app.test" }) }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import {
  completeVerification,
  findVerificationTarget,
  sendExistingAccountNotice,
  sendVerificationEmail,
} from "@/lib/email-verification";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const future = () => new Date(Date.now() + 60_000);
const past = () => new Date(Date.now() - 1000);

beforeEach(() => {
  vi.resetAllMocks();
  // Interactive transactions run against the same mock; array ones resolve.
  db.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === "function" ? arg(db) : Promise.resolve([])
  );
  db.emailVerificationToken.deleteMany.mockResolvedValue({ count: 1 });
  // The locked user row exists.
  db.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
});

describe("sendVerificationEmail", () => {
  it("stores only the token hash and emails a link containing the raw token", async () => {
    await sendVerificationEmail({ id: 7, email: "a@b.co", name: "Ann" });

    const { data } = db.emailVerificationToken.create.mock.calls[0][0];
    const { text, to } = sendEmail.mock.calls[0][0];
    const token = /token=([0-9a-f]+)/.exec(text)?.[1];

    expect(to).toBe("a@b.co");
    expect(token).toHaveLength(64);
    expect(data.tokenHash).toBe(sha256(token!));
    expect(text).toContain("http://app.test/authorization/verify?token=");
    expect(text).toContain("choose a password");
    expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("invalidates earlier links for the user", async () => {
    await sendVerificationEmail({ id: 7, email: "a@b.co", name: "Ann" });

    expect(db.emailVerificationToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
  });

  it("locks the user row (NO KEY UPDATE) before replacing tokens, so parallel sends run one at a time", async () => {
    await sendVerificationEmail({ id: 7, email: "a@b.co", name: "Ann" });

    const [sql, userId] = db.$queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(7);
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.emailVerificationToken.deleteMany.mock.invocationCallOrder[0]
    );
  });

  it("writes and sends nothing when the account was deleted meanwhile", async () => {
    db.$queryRaw.mockResolvedValue([]);

    await sendVerificationEmail({ id: 7, email: "a@b.co", name: "Ann" });

    expect(db.emailVerificationToken.deleteMany).not.toHaveBeenCalled();
    expect(db.emailVerificationToken.create).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("sendExistingAccountNotice", () => {
  it("points the owner to password reset and escapes the name", async () => {
    await sendExistingAccountNotice({ email: "a@b.co", name: "<Ann>" });

    const { to, text, html } = sendEmail.mock.calls[0][0];

    expect(to).toBe("a@b.co");
    expect(text).toContain("http://app.test/authorization/forgot-password");
    expect(html).not.toContain("<Ann>");
  });
});

describe("findVerificationTarget", () => {
  it("returns the name and masked email for a usable link without using it up", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue({
      expiresAt: future(),
      user: { name: "Ann", email: "annabel@example.com", emailVerified: null },
    });

    expect(await findVerificationTarget("good")).toEqual({
      name: "Ann",
      maskedEmail: "a•••l@example.com",
    });
    expect(db.emailVerificationToken.findUnique.mock.calls[0][0].where).toEqual({
      tokenHash: sha256("good"),
    });
    expect(db.emailVerificationToken.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["unknown", null],
    ["expired", { expiresAt: past(), user: { name: "Ann", emailVerified: null } }],
    ["already verified", { expiresAt: future(), user: { name: "Ann", emailVerified: new Date() } }],
  ])("returns null for an %s link", async (_label, record) => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record);

    expect(await findVerificationTarget("x")).toBeNull();
  });
});

describe("completeVerification", () => {
  const record = (overrides = {}) => ({
    id: 1,
    userId: 7,
    expiresAt: future(),
    user: { emailVerified: null },
    ...overrides,
  });

  it("returns null for an unknown token", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(null);

    expect(await completeVerification("nope", "hash", "Ann")).toBeNull();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("rejects and removes an expired token", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record({ expiresAt: past() }));

    expect(await completeVerification("old", "hash", "Ann")).toBeNull();
    expect(db.emailVerificationToken.deleteMany).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("never changes the password of an already-verified account", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(
      record({ user: { emailVerified: new Date() } })
    );

    expect(await completeVerification("good", "hash", "Ann")).toBeNull();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("loses to a concurrent use of the same token", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record());
    db.emailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });

    expect(await completeVerification("good", "hash", "Ann")).toBeNull();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("sets the password and name, verifies, ends sessions and voids every link", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record());
    db.user.update.mockResolvedValue({ sessionVersion: 3 });

    expect(await completeVerification("good", "hash", "Ann L")).toEqual({
      userId: 7,
      sessionVersion: 3,
    });
    expect(db.emailVerificationToken.findUnique.mock.calls[0][0].where).toEqual({
      tokenHash: sha256("good"),
    });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 7, emailVerified: null },
      data: { emailVerified: expect.any(Date) },
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { passwordHash: "hash", sessionVersion: { increment: 1 }, name: "Ann L" },
      select: { sessionVersion: true },
    });
    expect(db.emailVerificationToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(db.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(db.oAuthLinkRequest.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } });
  });
  it("locks the user row before using up the token", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record());
    db.user.update.mockResolvedValue({ sessionVersion: 3 });

    await completeVerification("good", "hash", "Ann");

    const [sql, userId] = db.$queryRaw.mock.calls[0];
    expect(sql.join("?")).toContain("FOR NO KEY UPDATE");
    expect(userId).toBe(7);
    // Same order as the OAuth takeover (user row, then tokens), so they can't deadlock.
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.emailVerificationToken.deleteMany.mock.invocationCallOrder[0]
    );
  });

  it("does not lock the user when the account is already verified", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(
      record({ user: { emailVerified: new Date() } })
    );

    await completeVerification("good", "hash", "Ann");

    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("does not lock the user for an expired token", async () => {
    db.emailVerificationToken.findUnique.mockResolvedValue(record({ expiresAt: new Date(Date.now() - 1) }));

    await completeVerification("good", "hash", "Ann");

    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
