import { SignJWT, decodeJwt } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "test-secret";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("react", () => ({ cache: <T>(fn: T) => fn }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: mocks.cookieGet, set: mocks.cookieSet }),
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ SESSION_SECRET: SECRET }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.userFindUnique } },
}));

import { createSession, getCurrentUser, setSessionCookie } from "@/lib/session";

const sign = (payload: Record<string, unknown>) =>
  new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));

const dbUser = (overrides = {}) => ({
  id: 3,
  name: "Ada",
  email: "ada@example.com",
  plan: "Basic",
  emailVerified: new Date(),
  sessionVersion: 0,
  ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getCurrentUser", () => {
  it("accepts a token from before sessionVersion while the account is at 0", async () => {
    mocks.cookieGet.mockReturnValue({ value: await sign({ userId: 3 }) });
    mocks.userFindUnique.mockResolvedValue(dbUser());

    expect(await getCurrentUser()).toEqual({
      id: 3,
      name: "Ada",
      email: "ada@example.com",
      plan: "Basic",
    });
  });

  it("rejects a session issued before the last password change", async () => {
    mocks.cookieGet.mockReturnValue({ value: await createSession(3, 0) });
    mocks.userFindUnique.mockResolvedValue(dbUser({ sessionVersion: 1 }));

    expect(await getCurrentUser()).toBeNull();
  });

  it("accepts a session issued after it", async () => {
    mocks.cookieGet.mockReturnValue({ value: await createSession(3, 1) });
    mocks.userFindUnique.mockResolvedValue(dbUser({ sessionVersion: 1 }));

    expect(await getCurrentUser()).not.toBeNull();
  });

  it("rejects an unverified account", async () => {
    mocks.cookieGet.mockReturnValue({ value: await createSession(3, 0) });
    mocks.userFindUnique.mockResolvedValue(dbUser({ emailVerified: null }));

    expect(await getCurrentUser()).toBeNull();
  });
});

describe("setSessionCookie", () => {
  it("embeds the account's current sessionVersion", async () => {
    mocks.userFindUnique.mockResolvedValue({ sessionVersion: 4 });

    await setSessionCookie(3);

    const [name, token] = mocks.cookieSet.mock.calls[0];

    expect(name).toBe("session");
    expect(decodeJwt(token)).toMatchObject({ userId: 3, sv: 4 });
  });

  it("uses a version passed by the caller without reading it again", async () => {
    await setSessionCookie(3, 7);

    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(decodeJwt(mocks.cookieSet.mock.calls[0][1])).toMatchObject({ userId: 3, sv: 7 });
  });

  it("refuses to sign in a user that no longer exists", async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    await expect(setSessionCookie(3)).rejects.toThrow();
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });
});
