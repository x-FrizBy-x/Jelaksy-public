import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
  createAuthorizationUrl: vi.fn(),
  fetchOAuthProfile: vi.fn(),
  findOrCreateOAuthUser: vi.fn(),
  setSessionCookie: vi.fn(),
  requestOAuthLink: vi.fn(),
  after: vi.fn(),
}));

vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
    delete: mocks.cookieDelete,
  }),
}));
vi.mock("arctic", () => ({
  generateState: () => "state-1",
  generateCodeVerifier: () => "verifier-1",
}));
vi.mock("@/lib/session", () => ({ setSessionCookie: mocks.setSessionCookie }));
vi.mock("@/lib/oauth", () => ({
  isOAuthProvider: (value: string) => value === "google" || value === "github",
  createAuthorizationUrl: mocks.createAuthorizationUrl,
  fetchOAuthProfile: mocks.fetchOAuthProfile,
  findOrCreateOAuthUser: mocks.findOrCreateOAuthUser,
  requestOAuthLink: mocks.requestOAuthLink,
  LINK_BROWSER_COOKIE: "oauth_link_browser",
  LINK_REQUEST_TTL_MS: 60 * 60 * 1000,
}));

import { GET as start } from "@/app/api/auth/oauth/[provider]/route";
import { GET as callback } from "@/app/api/auth/oauth/[provider]/callback/route";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const ctx = (provider: string) => ({ params: Promise.resolve({ provider }) });
const callbackRequest = (query: string) =>
  new Request(`http://app.test/api/auth/oauth/google/callback?${query}`);

function storedCookies(state: string | undefined, verifier: string | undefined, linkBrowser?: string) {
  mocks.cookieGet.mockImplementation((name: string) => {
    if (name === "oauth_link_browser") return linkBrowser === undefined ? undefined : { value: linkBrowser };
    const value = name.startsWith("oauth_state_") ? state : verifier;
    return value === undefined ? undefined : { value };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("OAuth start route", () => {
  it("rejects an unknown provider", async () => {
    await expect(start(new Request("http://app.test"), ctx("apple"))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_unavailable"
    );
  });

  it("reports unavailable when credentials aren't configured", async () => {
    mocks.createAuthorizationUrl.mockReturnValue(null);

    await expect(start(new Request("http://app.test"), ctx("google"))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_unavailable"
    );
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("stores state and verifier in httpOnly cookies and redirects to the provider", async () => {
    mocks.createAuthorizationUrl.mockReturnValue(new URL("https://accounts.google.com/auth"));

    await expect(start(new Request("http://app.test"), ctx("google"))).rejects.toThrow(
      "REDIRECT:https://accounts.google.com/auth"
    );
    expect(mocks.createAuthorizationUrl).toHaveBeenCalledWith("google", "state-1", "verifier-1");
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "oauth_state_google",
      "state-1",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 600 })
    );
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "oauth_verifier_google",
      "verifier-1",
      expect.objectContaining({ httpOnly: true })
    );
  });
});

describe("OAuth callback route", () => {
  const failed = "REDIRECT:/authorization?error=oauth_failed";

  it("rejects an unknown provider", async () => {
    await expect(callback(callbackRequest("code=c&state=s"), ctx("apple"))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_unavailable"
    );
  });

  it.each([
    ["a state that doesn't match the cookie", "code=c&state=other", "state-1", "v"],
    ["a missing code", "state=state-1", "state-1", "v"],
    ["a missing state cookie", "code=c&state=state-1", undefined, "v"],
    ["a missing verifier cookie", "code=c&state=state-1", "state-1", undefined],
  ])("fails on %s and never calls the provider", async (_name, query, state, verifier) => {
    storedCookies(state, verifier);

    await expect(callback(callbackRequest(query), ctx("google"))).rejects.toThrow(failed);
    expect(mocks.fetchOAuthProfile).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("clears the one-time cookies on every attempt", async () => {
    storedCookies("state-1", "v");

    await expect(callback(callbackRequest("code=c&state=bad"), ctx("google"))).rejects.toThrow(failed);
    expect(mocks.cookieDelete).toHaveBeenCalledWith("oauth_state_google");
    expect(mocks.cookieDelete).toHaveBeenCalledWith("oauth_verifier_google");
  });

  it("fails when the provider exchange throws", async () => {
    storedCookies("state-1", "v");
    mocks.fetchOAuthProfile.mockRejectedValue(new Error("bad code"));

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("google"))).rejects.toThrow(failed);
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("reports unavailable when the provider isn't configured", async () => {
    storedCookies("state-1", "v");
    mocks.fetchOAuthProfile.mockResolvedValue(null);

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("google"))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_unavailable"
    );
  });

  it("reports an unverified provider email without signing in", async () => {
    storedCookies("state-1", "v");
    mocks.fetchOAuthProfile.mockResolvedValue({ providerAccountId: "1" });
    mocks.findOrCreateOAuthUser.mockResolvedValue({ kind: "email_unverified" });

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("google"))).rejects.toThrow(
      "REDIRECT:/authorization?error=oauth_email_unverified"
    );
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("signs the user in on success", async () => {
    storedCookies("state-1", "verifier-1");
    mocks.fetchOAuthProfile.mockResolvedValue({ providerAccountId: "1" });
    mocks.findOrCreateOAuthUser.mockResolvedValue({ kind: "signed_in", userId: 9, sessionVersion: 3 });

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("google"))).rejects.toThrow(
      "REDIRECT:/platform"
    );
    expect(mocks.fetchOAuthProfile).toHaveBeenCalledWith("google", "c", "verifier-1");
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(9, 3);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("asks the owner to confirm by email instead of signing in to their account", async () => {
    storedCookies("state-1", "verifier-1");
    mocks.fetchOAuthProfile.mockResolvedValue({ providerAccountId: "gh-1", handle: "ann-codes" });
    mocks.findOrCreateOAuthUser.mockResolvedValue({
      kind: "confirm_link",
      userId: 4,
      email: "ann@example.com",
    });
    mocks.requestOAuthLink.mockRejectedValue(new Error("smtp down"));

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("github"))).rejects.toThrow(
      "REDIRECT:/authorization?notice=oauth_link_sent"
    );
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    // Sent after the response.
    expect(mocks.requestOAuthLink).not.toHaveBeenCalled();

    // A failed send is logged, not thrown.
    await mocks.after.mock.calls[0][0]();
    // The request stores the hash of the cookie this browser just got.
    const [name, nonce, options] = mocks.cookieSet.mock.calls[0];
    expect(name).toBe("oauth_link_browser");
    expect(nonce).toHaveLength(64);
    expect(options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
    expect(mocks.requestOAuthLink).toHaveBeenCalledWith(
      "github",
      { providerAccountId: "gh-1", handle: "ann-codes" },
      { userId: 4, email: "ann@example.com" },
      sha256(nonce)
    );
    expect(console.error).toHaveBeenCalled();
  });

  it("reuses this browser's link cookie so its other pending requests stay valid", async () => {
    storedCookies("state-1", "verifier-1", "existing-nonce");
    mocks.fetchOAuthProfile.mockResolvedValue({ providerAccountId: "g-1", handle: null });
    mocks.requestOAuthLink.mockResolvedValue(undefined);
    mocks.findOrCreateOAuthUser.mockResolvedValue({
      kind: "confirm_link",
      userId: 4,
      email: "ann@example.com",
    });

    await expect(callback(callbackRequest("code=c&state=state-1"), ctx("google"))).rejects.toThrow(
      "REDIRECT:/authorization?notice=oauth_link_sent"
    );
    expect(mocks.cookieSet.mock.calls[0][1]).toBe("existing-nonce");
    await mocks.after.mock.calls[0][0]();
    expect(mocks.requestOAuthLink.mock.calls[0][3]).toBe(sha256("existing-nonce"));
  });
});
