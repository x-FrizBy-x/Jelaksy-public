import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  afterQueue: [] as (() => Promise<unknown> | unknown)[],
  userFindUnique: vi.fn(),
  hash: vi.fn(),
  compare: vi.fn(),
  cookieDelete: vi.fn(),
  isLoginThrottled: vi.fn(),
  recordLoginFailure: vi.fn(),
  clearLoginFailures: vi.fn(),
  isThrottled: vi.fn(),
  recordAttempt: vi.fn(),
  setSessionCookie: vi.fn(),
  completeVerification: vi.fn(),
  completePasswordReset: vi.fn(),
  handlePasswordResetRequest: vi.fn(),
  handleRegistration: vi.fn(),
  resendVerificationLink: vi.fn(),
  confirmOAuthLink: vi.fn(),
}));

// redirect() throws in Next; mirror that so code after it can't run.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    delete: mocks.cookieDelete,
    get: (name: string) => (name === "oauth_link_browser" ? { value: "nonce" } : undefined),
  }),
  headers: async () => new Headers(),
}));
// after() callbacks are queued so tests can check what runs post-response.
vi.mock("next/server", () => ({
  after: (task: () => unknown) => {
    mocks.afterQueue.push(task);
  },
}));
vi.mock("bcryptjs", () => ({
  default: { hash: mocks.hash, compare: mocks.compare },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.userFindUnique } },
}));
vi.mock("@/lib/session", () => ({ setSessionCookie: mocks.setSessionCookie }));
vi.mock("@/lib/login-throttle", () => ({
  clearLoginFailures: mocks.clearLoginFailures,
  isLoginThrottled: mocks.isLoginThrottled,
  recordLoginFailure: mocks.recordLoginFailure,
  isThrottled: mocks.isThrottled,
  recordAttempt: mocks.recordAttempt,
}));
vi.mock("@/lib/email-verification", () => ({
  completeVerification: mocks.completeVerification,
}));
vi.mock("@/lib/password-reset", () => ({
  completePasswordReset: mocks.completePasswordReset,
  handlePasswordResetRequest: mocks.handlePasswordResetRequest,
}));
vi.mock("@/lib/oauth", () => ({
  LINK_BROWSER_COOKIE: "oauth_link_browser",
  confirmOAuthLink: mocks.confirmOAuthLink,
}));
vi.mock("@/lib/registration", () => ({
  handleRegistration: mocks.handleRegistration,
  resendVerificationLink: mocks.resendVerificationLink,
}));

import {
  completeSignup,
  confirmProviderLink,
  loginUser,
  registerUser,
  requestPasswordReset,
  resendVerification,
  resetPassword,
} from "@/app/authorization/actions";

function form(fields: Record<string, string>) {
  const data = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    data.set(key, value);
  }

  return data;
}

const check = (email: string) =>
  `REDIRECT:/authorization/check-email?email=${encodeURIComponent(email)}`;

async function runAfter() {
  for (const task of mocks.afterQueue.splice(0)) {
    await task();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.afterQueue.length = 0;
  mocks.hash.mockResolvedValue("new-hash");
  mocks.handleRegistration.mockResolvedValue(undefined);
  mocks.resendVerificationLink.mockResolvedValue(undefined);
  mocks.handlePasswordResetRequest.mockResolvedValue(undefined);
});

describe("registerUser", () => {
  const registerForm = (overrides: Record<string, string> = {}) =>
    form({ name: "Ada", email: "Ada@Example.com", ...overrides });

  it("answers with check-email and does the account work after the response", async () => {
    await expect(registerUser({}, registerForm())).rejects.toThrow(check("ada@example.com"));

    expect(mocks.recordAttempt).toHaveBeenCalledWith("register", "ada@example.com", "unknown");
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.handleRegistration).not.toHaveBeenCalled();

    await runAfter();

    expect(mocks.handleRegistration).toHaveBeenCalledWith({ name: "Ada", email: "ada@example.com" });
  });

  it("never hashes or stores a password", async () => {
    await expect(registerUser({}, registerForm({ password: "x" }))).rejects.toThrow();
    await runAfter();

    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.handleRegistration.mock.calls[0][0]).not.toHaveProperty("password");
  });

  it("refuses while throttled and queues nothing", async () => {
    mocks.isThrottled.mockResolvedValue(true);

    const result = await registerUser({}, registerForm());

    expect(result.error).toMatch(/Too many requests/);
    expect(mocks.recordAttempt).not.toHaveBeenCalled();
    expect(mocks.afterQueue).toHaveLength(0);
  });

  it("echoes the fields back on a validation error", async () => {
    const result = await registerUser({}, registerForm({ email: "not-an-email" }));

    expect(result).toEqual({
      error: "Please enter a valid email address.",
      values: { name: "Ada", email: "not-an-email" },
    });
    expect(mocks.isThrottled).not.toHaveBeenCalled();
  });

  it("logs instead of failing when the post-response work throws", async () => {
    mocks.handleRegistration.mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(registerUser({}, registerForm())).rejects.toThrow(check("ada@example.com"));
    await runAfter();

    expect(log).toHaveBeenCalled();
  });
});

describe("completeSignup", () => {
  const signupForm = (overrides: Record<string, string> = {}) =>
    form({
      token: "good",
      name: "Ada",
      password: "correct horse",
      "confirm-password": "correct horse",
      ...overrides,
    });

  it.each([
    [{ "confirm-password": "other horse" }, "Passwords do not match."],
    [{ password: "short", "confirm-password": "short" }, "Password must be at least 8 characters."],
    [{ password: "é".repeat(40), "confirm-password": "é".repeat(40) }, "Password must be at most 72 bytes."],
    [{ name: "  " }, "Please fill in all fields."],
  ])("rejects %o before touching the token", async (overrides, message) => {
    const result = await completeSignup({}, signupForm(overrides));

    expect(result.error).toBe(message);
    expect(mocks.completeVerification).not.toHaveBeenCalled();
  });

  it("sets the password and name, signs in and redirects", async () => {
    mocks.completeVerification.mockResolvedValue({ userId: 5, sessionVersion: 1 });

    await expect(completeSignup({}, signupForm({ name: " Ada L " }))).rejects.toThrow(
      "REDIRECT:/platform"
    );
    expect(mocks.completeVerification).toHaveBeenCalledWith("good", "new-hash", "Ada L");
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(5, 1);
  });

  it("redirects to an error without a session for a bad token", async () => {
    mocks.completeVerification.mockResolvedValue(null);

    await expect(completeSignup({}, signupForm())).rejects.toThrow(
      "REDIRECT:/authorization?error=verify_invalid"
    );
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("does not try a missing token", async () => {
    await expect(completeSignup({}, signupForm({ token: "" }))).rejects.toThrow(
      "REDIRECT:/authorization?error=verify_invalid"
    );
    expect(mocks.completeVerification).not.toHaveBeenCalled();
  });
});

describe("loginUser", () => {
  const loginForm = (email = "Ada@Example.com", password = "correct horse") =>
    form({ email, password });
  const verifiedUser = { id: 3, passwordHash: "h", emailVerified: new Date(), sessionVersion: 2 };
  const invalid = "Invalid email or password.";

  it("rejects empty fields without touching the database", async () => {
    const result = await loginUser({}, loginForm("", ""));

    expect(result.error).toBe("Please enter your email and password.");
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });

  it("refuses while throttled", async () => {
    mocks.isLoginThrottled.mockResolvedValue(true);

    const result = await loginUser({}, loginForm());

    expect(result.error).toMatch(/Too many failed attempts/);
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("records a failure for a wrong password", async () => {
    mocks.userFindUnique.mockResolvedValue(verifiedUser);
    mocks.compare.mockResolvedValue(false);

    const result = await loginUser({}, loginForm());

    expect(result.error).toBe(invalid);
    expect(mocks.recordLoginFailure).toHaveBeenCalledWith("ada@example.com", "unknown");
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("gives the same message for an unknown email and a passwordless account", async () => {
    mocks.compare.mockResolvedValue(true);

    mocks.userFindUnique.mockResolvedValue(null);
    expect((await loginUser({}, loginForm())).error).toBe(invalid);

    mocks.userFindUnique.mockResolvedValue({ ...verifiedUser, passwordHash: null });
    expect((await loginUser({}, loginForm())).error).toBe(invalid);

    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("sends an unverified user to check-email only after the right password", async () => {
    mocks.userFindUnique.mockResolvedValue({ ...verifiedUser, emailVerified: null });
    mocks.compare.mockResolvedValue(true);

    await expect(loginUser({}, loginForm())).rejects.toThrow(check("ada@example.com"));
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("signs a verified user in and clears their failures", async () => {
    mocks.userFindUnique.mockResolvedValue(verifiedUser);
    mocks.compare.mockResolvedValue(true);

    await expect(loginUser({}, loginForm())).rejects.toThrow("REDIRECT:/platform");
    expect(mocks.clearLoginFailures).toHaveBeenCalledWith("ada@example.com");
    // Signed with the version read alongside the password, not a fresh one.
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(3, 2);
  });
});

describe("resendVerification", () => {
  const generic = "If that address needs verification, we've sent a new link.";

  it("uses its own bucket and sends after the response", async () => {
    const result = await resendVerification({}, form({ email: "Ada@Example.com" }));

    expect(result.message).toBe(generic);
    expect(mocks.recordAttempt).toHaveBeenCalledWith("resend", "ada@example.com", "unknown");
    expect(mocks.resendVerificationLink).not.toHaveBeenCalled();

    await runAfter();

    expect(mocks.resendVerificationLink).toHaveBeenCalledWith("ada@example.com");
  });

  it("refuses while throttled and queues nothing", async () => {
    mocks.isThrottled.mockResolvedValue(true);

    const result = await resendVerification({}, form({ email: "ada@example.com" }));

    expect(result.message).toMatch(/Too many requests/);
    expect(mocks.afterQueue).toHaveLength(0);
  });
});

describe("requestPasswordReset", () => {
  const sent = "If an account uses that address, we've sent a reset link. It expires in 1 hour.";

  it("gives the same answer for any address and sends after the response", async () => {
    const result = await requestPasswordReset({}, form({ email: "Ada@Example.com" }));

    expect(result.message).toBe(sent);
    expect(mocks.recordAttempt).toHaveBeenCalledWith("reset", "ada@example.com", "unknown");
    expect(mocks.userFindUnique).not.toHaveBeenCalled();

    await runAfter();

    expect(mocks.handlePasswordResetRequest).toHaveBeenCalledWith("ada@example.com");
  });

  it("rejects a malformed address without recording anything", async () => {
    const result = await requestPasswordReset({}, form({ email: "nope" }));

    expect(result.error).toBe("Please enter a valid email address.");
    expect(mocks.recordAttempt).not.toHaveBeenCalled();
  });

  it("refuses while throttled and queues nothing", async () => {
    mocks.isThrottled.mockResolvedValue(true);

    const result = await requestPasswordReset({}, form({ email: "ada@example.com" }));

    expect(result.error).toMatch(/Too many requests/);
    expect(mocks.afterQueue).toHaveLength(0);
  });
});

describe("resetPassword", () => {
  const resetForm = (overrides: Record<string, string> = {}) =>
    form({ token: "good", password: "new password", "confirm-password": "new password", ...overrides });

  it("validates the fields before touching the token", async () => {
    const result = await resetPassword({}, resetForm({ "confirm-password": "nope nope" }));

    expect(result.error).toBe("Passwords do not match.");
    expect(mocks.completePasswordReset).not.toHaveBeenCalled();
  });

  it("changes the password, signs out and sends to login without a session", async () => {
    mocks.completePasswordReset.mockResolvedValue({
      userId: 3,
      email: "ada@example.com",
      removedProviderLinks: 0,
    });

    await expect(resetPassword({}, resetForm())).rejects.toThrow(
      /^REDIRECT:\/authorization\?notice=password_reset$/
    );
    expect(mocks.completePasswordReset).toHaveBeenCalledWith("good", "new-hash");
    expect(mocks.clearLoginFailures).toHaveBeenCalledWith("ada@example.com");
    expect(mocks.cookieDelete).toHaveBeenCalledWith("session");
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("says so when the reset removed unconfirmed Google/GitHub links", async () => {
    mocks.completePasswordReset.mockResolvedValue({
      userId: 3,
      email: "ada@example.com",
      removedProviderLinks: 1,
    });

    await expect(resetPassword({}, resetForm())).rejects.toThrow(
      /^REDIRECT:\/authorization\?notice=password_reset_unlinked$/
    );
  });

  it("redirects to request a new link for a bad token", async () => {
    mocks.completePasswordReset.mockResolvedValue(null);

    await expect(resetPassword({}, resetForm())).rejects.toThrow(
      "REDIRECT:/authorization/forgot-password?error=reset_invalid"
    );
    expect(mocks.cookieDelete).not.toHaveBeenCalled();
  });
});

describe("confirmProviderLink", () => {
  it("links the provider and sends the user to sign in with it, without signing in", async () => {
    mocks.confirmOAuthLink.mockResolvedValue({ status: "linked", provider: "github" });

    await expect(confirmProviderLink({}, form({ token: "tok" }))).rejects.toThrow(
      "REDIRECT:/authorization?notice=oauth_linked_github"
    );
    expect(mocks.confirmOAuthLink).toHaveBeenCalledWith("tok", "nonce");
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("keeps the link usable and explains when opened in another browser", async () => {
    mocks.confirmOAuthLink.mockResolvedValue({ status: "wrong_browser" });

    expect(await confirmProviderLink({}, form({ token: "tok" }))).toEqual({
      error: "Open this link in the browser you signed in with.",
    });
  });

  it("reports an invalid, expired or used link", async () => {
    mocks.confirmOAuthLink.mockResolvedValue({ status: "invalid" });

    await expect(confirmProviderLink({}, form({ token: "tok" }))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_link_invalid"
    );
  });

  it("reports a provider account that belongs to another user", async () => {
    mocks.confirmOAuthLink.mockResolvedValue({ status: "linked_elsewhere", provider: "google" });

    await expect(confirmProviderLink({}, form({ token: "tok" }))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_link_elsewhere"
    );
  });

  it("rejects a missing token without touching the database", async () => {
    await expect(confirmProviderLink({}, form({}))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_link_invalid"
    );
    expect(mocks.confirmOAuthLink).not.toHaveBeenCalled();
  });

  it("shows a retryable error when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.confirmOAuthLink.mockRejectedValue(new Error("db down"));

    expect(await confirmProviderLink({}, form({ token: "tok" }))).toEqual({
      error: "Something went wrong. Please try again.",
    });
  });
});
