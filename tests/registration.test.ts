import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class KnownRequestError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }

  return {
    KnownRequestError,
    userCreate: vi.fn(),
    userFindUnique: vi.fn(),
    userUpdate: vi.fn(),
    claimOnce: vi.fn(),
    sendVerificationEmail: vi.fn(),
    sendExistingAccountNotice: vi.fn(),
    wasVerificationRecentlySent: vi.fn(),
  };
});

vi.mock("@/app/generated/prisma/client", () => ({
  Prisma: { PrismaClientKnownRequestError: mocks.KnownRequestError },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      create: mocks.userCreate,
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
    },
  },
}));
vi.mock("@/lib/login-throttle", () => ({ claimOnce: mocks.claimOnce }));
vi.mock("@/lib/email-verification", () => ({
  sendVerificationEmail: mocks.sendVerificationEmail,
  sendExistingAccountNotice: mocks.sendExistingAccountNotice,
  wasVerificationRecentlySent: mocks.wasVerificationRecentlySent,
}));

import { handleRegistration, resendVerificationLink } from "@/lib/registration";

const input = { name: "Mallory", email: "ada@example.com" };
const duplicate = () => mocks.userCreate.mockRejectedValue(new mocks.KnownRequestError("P2002"));
const stored = { id: 1, email: "ada@example.com", name: "Ada" };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("handleRegistration", () => {
  it("creates a passwordless account for a new address and sends the link", async () => {
    mocks.userCreate.mockResolvedValue({ id: 2, email: "ada@example.com", name: "Mallory" });

    await handleRegistration(input);

    expect(mocks.userCreate.mock.calls[0][0].data).toEqual({
      name: "Mallory",
      email: "ada@example.com",
    });
    expect(mocks.sendVerificationEmail).toHaveBeenCalledWith({
      id: 2,
      email: "ada@example.com",
      name: "Mallory",
    });
  });

  it("only resends the link for an unverified address, with the stored name", async () => {
    duplicate();
    mocks.userFindUnique.mockResolvedValue({ ...stored, emailVerified: null });
    mocks.wasVerificationRecentlySent.mockResolvedValue(false);

    await handleRegistration(input);

    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.sendVerificationEmail).toHaveBeenCalledWith({ ...stored, emailVerified: null });
  });

  it("sends nothing for an unverified address inside the cooldown", async () => {
    duplicate();
    mocks.userFindUnique.mockResolvedValue({ ...stored, emailVerified: null });
    mocks.wasVerificationRecentlySent.mockResolvedValue(true);

    await handleRegistration(input);

    expect(mocks.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("sends the owner of a verified address one notice per window", async () => {
    duplicate();
    mocks.userFindUnique.mockResolvedValue({ ...stored, emailVerified: new Date() });

    mocks.claimOnce.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await handleRegistration(input);
    await handleRegistration(input);

    expect(mocks.claimOnce).toHaveBeenCalledWith("notice:email:ada@example.com");
    expect(mocks.sendExistingAccountNotice).toHaveBeenCalledOnce();
    expect(mocks.sendVerificationEmail).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("rethrows other database errors", async () => {
    mocks.userCreate.mockRejectedValue(new Error("db down"));

    await expect(handleRegistration(input)).rejects.toThrow("db down");
  });
});

describe("resendVerificationLink", () => {
  it("sends only to an unverified address outside the cooldown", async () => {
    mocks.wasVerificationRecentlySent.mockResolvedValue(false);

    mocks.userFindUnique.mockResolvedValue(null);
    await resendVerificationLink("x@example.com");

    mocks.userFindUnique.mockResolvedValue({ ...stored, emailVerified: new Date() });
    await resendVerificationLink("ada@example.com");

    expect(mocks.sendVerificationEmail).not.toHaveBeenCalled();

    mocks.userFindUnique.mockResolvedValue({ ...stored, emailVerified: null });
    await resendVerificationLink("ada@example.com");

    expect(mocks.sendVerificationEmail).toHaveBeenCalledOnce();
  });
});
