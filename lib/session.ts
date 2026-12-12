import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { cache } from "react";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

const getSecretKey = () => new TextEncoder().encode(getEnv().SESSION_SECRET);

// `sv` is the user's sessionVersion at sign-in; a password change bumps it,
// which ends every session issued before.
export async function createSession(userId: number, sessionVersion: number) {
  return new SignJWT({ userId, sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("3d")
    .sign(getSecretKey());
}

// Pass the sessionVersion read together with the credential check (the login
// row, the transaction that set the password, or the statement that found the
// OAuth link). Reading it again here would let a sign-in that raced a password
// reset sign its session with the new version.
export async function setSessionCookie(userId: number, sessionVersion: number) {
  const session = await createSession(userId, sessionVersion);
  const cookieStore = await cookies();

  cookieStore.set("session", session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 3,
  });
}

export async function verifySession(token: string) {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());

    return {
      userId:
        typeof payload.userId === "number"
          ? payload.userId
          : null,
      // Tokens issued before sessionVersion existed carry no `sv`.
      sv: typeof payload.sv === "number" ? payload.sv : 0,
    };
  } catch {
    return null;
  }
}

// Deduplicated per request, so a page and its children share one lookup.
export const getCurrentUser = cache(async () => {
  const cookieStore = await cookies();
  const token = cookieStore.get("session")?.value;

  if (!token) {
    return null;
  }

  const session = await verifySession(token);

  if (!session?.userId) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: {
      id: session.userId,
    },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      plan: true,
      sessionVersion: true,
    },
  });

  // Also covers sessions issued before email verification existed.
  if (!user?.emailVerified || user.sessionVersion !== session.sv) {
    return null;
  }

  // sessionVersion lets actions that bump it check, under the row lock, that
  // this session wasn't revoked in the meantime.
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    plan: user.plan,
    sessionVersion: user.sessionVersion,
  };
});