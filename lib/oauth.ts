import { GitHub, Google, decodeIdToken, type OAuth2Tokens } from "arctic";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { sendEmail } from "@/lib/email";

export const OAUTH_PROVIDERS = ["google", "github"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const isOAuthProvider = (value: string): value is OAuthProvider =>
  (OAUTH_PROVIDERS as readonly string[]).includes(value);

export type OAuthProfile = {
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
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
  };
}

export const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
};

export type OAuthSignIn = {
  userId: number;
  // Set when the provider was just linked to an account its owner had already
  // verified: that owner should hear about it (sendProviderLinkedNotice).
  notifyEmail: string | null;
};

// Resolves the profile to a local user: an existing link, else an account
// with the same (provider-verified) email, else a new account. Null when the
// provider gives no verified email to match on.
//
// A double-submitted callback, or a registration of the same email racing this
// one, can make a create hit a unique index (P2002) after the lookups missed.
// The other request has then created the row, so one more pass finds it and
// takes the normal link or takeover path. This assumes the only unique
// indexes these writes can hit are User.email and OAuthAccount(provider,
// providerAccountId); revisit the retry if another is added.
export async function findOrCreateOAuthUser(provider: OAuthProvider, profile: OAuthProfile) {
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
): Promise<OAuthSignIn | null> {
  const linked = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: { provider, providerAccountId: profile.providerAccountId },
    },
    select: { userId: true },
  });

  if (linked) {
    return { userId: linked.userId, notifyEmail: null };
  }

  if (!profile.email || !profile.emailVerified) {
    return null;
  }

  const link = { provider, providerAccountId: profile.providerAccountId };
  const existing = await prisma.user.findUnique({
    where: { email: profile.email },
    select: { id: true, emailVerified: true },
  });

  if (existing) {
    // True when this sign-in took over an unverified account rather than
    // being added to one its owner had verified.
    const tookOver = await prisma.$transaction(async (tx) => {
      await tx.oAuthAccount.create({ data: { userId: existing.id, ...link } });

      if (existing.emailVerified) return false;

      // An unverified account may have been registered by someone else using
      // this address: drop its password, end its sessions and void its verify
      // and reset links on takeover. The emailVerified filter makes this a
      // no-op if the owner verified it since the lookup above; then the
      // provider account is only linked.
      const takeover = await tx.user.updateMany({
        where: { id: existing.id, emailVerified: null },
        data: { emailVerified: new Date(), passwordHash: null, sessionVersion: { increment: 1 } },
      });
      if (takeover.count === 0) return false;

      await tx.emailVerificationToken.deleteMany({ where: { userId: existing.id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: existing.id } });
      return true;
    });

    return { userId: existing.id, notifyEmail: tookOver ? null : profile.email };
  }

  const created = await prisma.user.create({
    data: {
      email: profile.email,
      name: profile.name,
      emailVerified: new Date(),
      oauthAccounts: { create: link },
    },
    select: { id: true },
  });

  return { userId: created.id, notifyEmail: null };
}

// A provider-verified email is linked to an existing account without asking
// (GitHub's verified emails can be stale, e.g. on a recycled domain), so the
// owner hears about it and can remove the sign-in method in Settings.
export async function sendProviderLinkedNotice(provider: OAuthProvider, email: string) {
  const label = OAUTH_PROVIDER_LABELS[provider];
  const settings = `${getEnv().APP_URL}/platform/settings`;
  const forgot = `${getEnv().APP_URL}/authorization/forgot-password`;

  await sendEmail({
    to: email,
    subject: `${label} sign-in was added to your Jelaksy account`,
    text: `Hi,\n\nSomeone signed in to your Jelaksy account with ${label} for the first time, so ${label} is now a sign-in method for it.\n\nIf this was you, there's nothing to do.\n\nIf it wasn't you, remove ${label} under "Sign-in & security" in Settings:\n${settings}\n\nThen reset your password, which also signs out every session:\n${forgot}`,
    html: `<p>Hi,</p><p>Someone signed in to your Jelaksy account with ${label} for the first time, so ${label} is now a sign-in method for it.</p><p>If this was you, there's nothing to do.</p><p>If it wasn't you, remove ${label} under "Sign-in &amp; security" in <a href="${settings}">Settings</a>, then <a href="${forgot}">reset your password</a>, which also signs out every session.</p>`,
  });
}
