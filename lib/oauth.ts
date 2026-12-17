import { GitHub, Google, decodeIdToken, type OAuth2Tokens } from "arctic";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { escapeHtml, maskEmail, sendEmail } from "@/lib/email";
import { hashToken, newToken } from "@/lib/email-verification";
import { lockUserRow } from "@/lib/password";

export const OAUTH_PROVIDERS = ["google", "github"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const isOAuthProvider = (value: string): value is OAuthProvider =>
  (OAUTH_PROVIDERS as readonly string[]).includes(value);

export type OAuthProfile = {
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  // A username the owner can recognise (GitHub login); null for Google.
  handle: string | null;
};

const redirectUri = (provider: OAuthProvider) =>
  `${getEnv().APP_URL}/api/auth/oauth/${provider}/callback`;

// Null when the provider's credentials aren't configured.
function getClient(provider: OAuthProvider) {
  const env = getEnv();

  if (provider === "google") {
    return env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? new Google(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, redirectUri(provider))
      : null;
  }

  return env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? new GitHub(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET, redirectUri(provider))
    : null;
}

export function createAuthorizationUrl(
  provider: OAuthProvider,
  state: string,
  codeVerifier: string
) {
  const client = getClient(provider);

  if (!client) {
    return null;
  }

  return client instanceof Google
    ? client.createAuthorizationURL(state, codeVerifier, ["openid", "profile", "email"])
    : client.createAuthorizationURL(state, ["user:email"]);
}

// Exchanges the callback code for the user's profile. Returns null when the
// provider isn't configured; throws if the provider rejects the exchange.
export async function fetchOAuthProfile(
  provider: OAuthProvider,
  code: string,
  codeVerifier: string
): Promise<OAuthProfile | null> {
  const client = getClient(provider);

  if (!client) {
    return null;
  }

  return client instanceof Google
    ? googleProfile(await client.validateAuthorizationCode(code, codeVerifier))
    : githubProfile(await client.validateAuthorizationCode(code));
}

function googleProfile(tokens: OAuth2Tokens): OAuthProfile {
  const claims = decodeIdToken(tokens.idToken()) as {
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  const email = (claims.email ?? "").toLowerCase();

  return {
    providerAccountId: claims.sub,
    email,
    emailVerified: claims.email_verified === true,
    name: claims.name || email.split("@")[0],
    handle: null,
  };
}

async function githubProfile(tokens: OAuth2Tokens): Promise<OAuthProfile> {
  const headers = {
    Authorization: `Bearer ${tokens.accessToken()}`,
    Accept: "application/vnd.github+json",
  };
  const [userResponse, emailsResponse] = await Promise.all([
    fetch("https://api.github.com/user", { headers }),
    fetch("https://api.github.com/user/emails", { headers }),
  ]);

  if (!userResponse.ok || !emailsResponse.ok) {
    throw new Error("GitHub profile request failed.");
  }

  const user = (await userResponse.json()) as {
    id: number;
    login: string;
    name: string | null;
  };
  const emails = (await emailsResponse.json()) as {
    email: string;
    primary: boolean;
    verified: boolean;
  }[];
  // Only the primary address counts, and only if GitHub verified it.
  const primary = emails.find((entry) => entry.primary);

  return {
    providerAccountId: String(user.id),
    email: (primary?.email ?? "").toLowerCase(),
    emailVerified: primary?.verified === true,
    name: user.name || user.login,
    handle: user.login,
  };
}

export const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
};

export const LINK_REQUEST_TTL_MS = 60 * 60 * 1000;
export const LINK_REQUEST_COOLDOWN_MS = 90 * 1000;
// Pending requests from different provider accounts per user, so several
// accounts holding a stale email can't flood the inbox.
export const MAX_PENDING_LINK_REQUESTS = 3;
// Link emails per user in any rolling 24 hours, across all provider accounts.
// Replaced requests stay (expired) until they are this old so they still
// count; clearing a user's requests (password set, provider removed) resets it.
export const LINK_REQUEST_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_LINK_REQUESTS_PER_DAY = 10;
// Ties a confirmation to the browser that signed in (see OAuthLinkRequest).
// Path "/" so the callback can read and reuse it; in production the __Host-
// prefix (Secure, path "/", no Domain) stops a sibling subdomain from planting
// its own value. Plain-HTTP localhost can't use the prefix.
export const LINK_BROWSER_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-oauth_link_browser" : "oauth_link_browser";

export type OAuthResolution =
  // sessionVersion is read together with the link, for setSessionCookie.
  | { kind: "signed_in"; userId: number; sessionVersion: number }
  // The email belongs to an account its owner verified: nothing is linked
  // until they confirm from that inbox (requestOAuthLink).
  | { kind: "confirm_link"; userId: number; email: string }
  // The provider gave no verified email to match on.
  | { kind: "email_unverified" };

// Resolves the profile to a local user: an existing link signs in; an email
// matching a verified account needs the owner's confirmation; one matching an
// unverified account takes it over; otherwise a new account is created.
//
// A double-submitted callback, or a registration of the same email racing this
// one, can make a create hit a unique index (P2002) after the lookups missed.
// The other request has then created the row, so one more pass finds it and
// takes the normal path. This assumes the only unique indexes these writes
// can hit are User.email and OAuthAccount(provider, providerAccountId);
// revisit the retry if another is added.
export async function findOrCreateOAuthUser(
  provider: OAuthProvider,
  profile: OAuthProfile
): Promise<OAuthResolution> {
  try {
    return await resolveOAuthUser(provider, profile);
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      throw error;
    }
    return resolveOAuthUser(provider, profile);
  }
}

async function resolveOAuthUser(
  provider: OAuthProvider,
  profile: OAuthProfile
): Promise<OAuthResolution> {
  // One statement reads the link and sessionVersion from the same snapshot. A
  // password reset removes unconfirmed links and bumps sessionVersion in one
  // transaction, so this sees either the link with the old version (the reset
  // then ends the session) or no link at all.
  const linked = await prisma.user.findFirst({
    where: {
      oauthAccounts: { some: { provider, providerAccountId: profile.providerAccountId } },
    },
    select: { id: true, sessionVersion: true },
  });

  if (linked) {
    return { kind: "signed_in", userId: linked.id, sessionVersion: linked.sessionVersion };
  }

  if (!profile.email || !profile.emailVerified) {
    return { kind: "email_unverified" };
  }

  // Takeover and new-account links were never approved from the inbox of an
  // account that existed before, so a later password reset removes them.
  const link = { provider, providerAccountId: profile.providerAccountId, inboxConfirmed: false };
  const existing = await prisma.user.findUnique({
    where: { email: profile.email },
    select: { id: true, emailVerified: true },
  });

  if (existing) {
    // A provider's verified email can be stale (e.g. a recycled domain), so
    // it never links to a verified account on its own.
    const confirm = { kind: "confirm_link", userId: existing.id, email: profile.email } as const;
    if (existing.emailVerified) return confirm;

    // An unverified account may have been registered by someone else using
    // this address: take it over, dropping its password, sessions and verify
    // and reset links. The emailVerified filter makes this a no-op if the
    // owner verified it since the lookup above; then it needs confirming too.
    // User row before token rows, the order verify and reset use.
    const tookOver = await prisma.$transaction(async (tx) => {
      const takeover = await tx.user.updateMany({
        where: { id: existing.id, emailVerified: null },
        data: { emailVerified: new Date(), passwordHash: null, sessionVersion: { increment: 1 } },
      });
      if (takeover.count === 0) return null;

      await tx.oAuthAccount.create({ data: { userId: existing.id, ...link } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: existing.id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: existing.id } });
      // The update above holds the row lock, so this is the version it set.
      const { sessionVersion } = await tx.user.findUniqueOrThrow({
        where: { id: existing.id },
        select: { sessionVersion: true },
      });
      return sessionVersion;
    });

    return tookOver === null
      ? confirm
      : { kind: "signed_in", userId: existing.id, sessionVersion: tookOver };
  }

  const created = await prisma.user.create({
    data: {
      email: profile.email,
      name: profile.name,
      emailVerified: new Date(),
      oauthAccounts: { create: link },
    },
    select: { id: true, sessionVersion: true },
  });

  return { kind: "signed_in", userId: created.id, sessionVersion: created.sessionVersion };
}

// Emails the owner a single-use link to confirm adding this provider account.
// Per provider account, at most one per cooldown and a new one voids the older;
// per user, at most MAX_LINK_REQUESTS_PER_DAY; other accounts' requests are
// left alone, so a stranger's sign-in can neither
// block nor replace the owner's own. browserHash is the SHA-256 of the cookie
// the callback set on the browser that signed in.
export async function requestOAuthLink(
  provider: OAuthProvider,
  account: { providerAccountId: string; handle: string | null },
  user: { userId: number; email: string },
  browserHash: string
) {
  const token = newToken();
  const thisAccount = { userId: user.userId, provider, providerAccountId: account.providerAccountId };

  const stored = await prisma.$transaction(async (tx) => {
    // NO KEY UPDATE serialises requests for one user, so the checks below
    // can't pass twice in parallel. User row before request rows.
    if (!(await lockUserRow(tx, user.userId))) return false;

    const recent = await tx.oAuthLinkRequest.findFirst({
      where: { ...thisAccount, createdAt: { gt: new Date(Date.now() - LINK_REQUEST_COOLDOWN_MS) } },
      select: { id: true },
    });
    if (recent) return false;

    const dayStart = new Date(Date.now() - LINK_REQUEST_DAILY_WINDOW_MS);
    const sentToday = await tx.oAuthLinkRequest.count({
      where: { userId: user.userId, createdAt: { gt: dayStart } },
    });
    if (sentToday >= MAX_LINK_REQUESTS_PER_DAY) return false;

    const othersPending = await tx.oAuthLinkRequest.count({
      where: {
        userId: user.userId,
        expiresAt: { gt: new Date() },
        NOT: { provider, providerAccountId: account.providerAccountId },
      },
    });
    if (othersPending >= MAX_PENDING_LINK_REQUESTS) return false;

    // This account's older request stops working but stays, so it still
    // counts toward the daily cap; rows past the daily window go.
    const now = new Date();
    await tx.oAuthLinkRequest.updateMany({
      where: { ...thisAccount, expiresAt: { gt: now } },
      // Strictly in the past: the confirm checks treat expiresAt == now as live.
      data: { expiresAt: new Date(now.getTime() - 1) },
    });
    await tx.oAuthLinkRequest.deleteMany({
      where: { userId: user.userId, createdAt: { lte: dayStart } },
    });
    await tx.oAuthLinkRequest.create({
      data: {
        ...thisAccount,
        providerHandle: account.handle,
        tokenHash: hashToken(token),
        browserHash,
        expiresAt: new Date(Date.now() + LINK_REQUEST_TTL_MS),
      },
    });
    return true;
  });

  if (!stored) return;

  const label = OAUTH_PROVIDER_LABELS[provider];
  const who = account.handle ? `${label} account "${account.handle}"` : `${label} account`;
  const link = `${getEnv().APP_URL}/authorization/link-provider?token=${token}`;

  await sendEmail({
    to: user.email,
    subject: `Confirm adding ${label} sign-in to your Jelaksy account`,
    text: `Hi,\n\nSomeone tried to sign in to Jelaksy with the ${who}, which uses this email address. Your account already exists, so ${label} isn't connected to it yet.\n\nIf this was you, open this link in the same browser you signed in with to let ${label} sign you in:\n${link}\n\nThe link expires in 1 hour. If it wasn't you, ignore this email; nothing about your account changes.`,
    html: `<p>Hi,</p><p>Someone tried to sign in to Jelaksy with the ${escapeHtml(who)}, which uses this email address. Your account already exists, so ${label} isn't connected to it yet.</p><p>If this was you, <a href="${link}">confirm to let ${label} sign you in</a>. Open it in the same browser you signed in with.</p><p>The link expires in 1 hour. If it wasn't you, ignore this email; nothing about your account changes.</p>`,
  });
}

const browserMatches = (stored: string, browserNonce: string | undefined) =>
  !!browserNonce && hashToken(browserNonce) === stored;

export type OAuthLinkTarget =
  | { status: "ok"; label: string; handle: string | null; maskedEmail: string }
  // A live link opened in a browser other than the one that signed in.
  | { status: "wrong_browser"; label: string };

// For the confirmation page: what the link would add, or null if it is
// unknown or expired. Uses nothing up.
export async function findOAuthLinkTarget(
  token: string,
  browserNonce: string | undefined
): Promise<OAuthLinkTarget | null> {
  const record = await prisma.oAuthLinkRequest.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      provider: true,
      providerHandle: true,
      browserHash: true,
      expiresAt: true,
      user: { select: { email: true } },
    },
  });

  if (!record || record.expiresAt.getTime() < Date.now() || !isOAuthProvider(record.provider)) {
    return null;
  }

  const label = OAUTH_PROVIDER_LABELS[record.provider];
  if (!browserMatches(record.browserHash, browserNonce)) {
    return { status: "wrong_browser", label };
  }

  return {
    status: "ok",
    label,
    handle: record.providerHandle,
    maskedEmail: maskEmail(record.user.email),
  };
}

export type OAuthLinkResult =
  | { status: "linked"; provider: OAuthProvider }
  | { status: "invalid" }
  // Opened in another browser; the link stays usable in the right one.
  | { status: "wrong_browser" }
  // That provider account is already a sign-in method for another account.
  | { status: "linked_elsewhere"; provider: OAuthProvider };

// Uses the token up and links the provider account. Needs the emailed token
// (proves the inbox) and the cookie of the browser that signed in (proves the
// confirmation is for the owner's own sign-in, not one a stranger started).
// It does not sign anyone in.
export async function confirmOAuthLink(
  token: string,
  browserNonce: string | undefined
): Promise<OAuthLinkResult> {
  return prisma.$transaction(async (tx) => {
    const record = await tx.oAuthLinkRequest.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        userId: true,
        provider: true,
        providerAccountId: true,
        browserHash: true,
        expiresAt: true,
      },
    });

    if (!record || !isOAuthProvider(record.provider)) {
      return { status: "invalid" };
    }

    if (record.expiresAt.getTime() < Date.now()) {
      await tx.oAuthLinkRequest.deleteMany({ where: { id: record.id } });
      return { status: "invalid" };
    }

    if (!browserMatches(record.browserHash, browserNonce)) {
      return { status: "wrong_browser" };
    }

    // User row before request and link rows, as in the other flows.
    await lockUserRow(tx, record.userId);

    // The row lock makes a concurrent use of the same token see count 0.
    const { count } = await tx.oAuthLinkRequest.deleteMany({ where: { id: record.id } });
    if (count !== 1) {
      return { status: "invalid" };
    }

    const provider = record.provider;
    const current = await tx.oAuthAccount.findUnique({
      where: {
        provider_providerAccountId: { provider, providerAccountId: record.providerAccountId },
      },
      select: { userId: true },
    });

    if (current) {
      if (current.userId !== record.userId) return { status: "linked_elsewhere", provider };
      // Already linked to this user (a link made before inboxConfirmed existed,
      // or a concurrent confirm): the owner has now approved it from the inbox.
      await tx.oAuthAccount.update({
        where: {
          provider_providerAccountId: { provider, providerAccountId: record.providerAccountId },
        },
        data: { inboxConfirmed: true },
      });
      return { status: "linked", provider };
    }

    await tx.oAuthAccount.create({
      data: {
        userId: record.userId,
        provider,
        providerAccountId: record.providerAccountId,
        inboxConfirmed: true,
      },
    });
    return { status: "linked", provider };
  });
}
