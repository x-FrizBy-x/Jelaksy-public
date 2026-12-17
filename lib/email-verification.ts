import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { maskEmail, sendEmail } from "@/lib/email";
import { applyNewPassword, lockUserRow } from "@/lib/password";

export const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const newToken = () => randomBytes(32).toString("hex");

// Issues a fresh link and invalidates any earlier ones for the user.
export async function sendVerificationEmail(user: {
  id: number;
  email: string;
  name: string;
}) {
  const token = newToken();

  const stored = await prisma.$transaction(async (tx) => {
    // User row before token rows, and one send at a time per user, so a
    // parallel send can't leave two live links (see lockUserRow).
    if (!(await lockUserRow(tx, user.id))) return false;

    await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } });
    await tx.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
      },
    });
    return true;
  });

  // The account was deleted in the meantime.
  if (!stored) return;

  const link = `${getEnv().APP_URL}/authorization/verify?token=${token}`;

  await sendEmail({
    to: user.email,
    subject: "Verify your email for Jelaksy",
    text: `Hi,\n\nConfirm your email and choose a password to finish creating your account:\n${link}\n\nThe link expires in 24 hours. If you didn't sign up, ignore this email.`,
    html: `<p>Hi,</p><p><a href="${link}">Confirm your email and choose a password</a> to finish creating your account.</p><p>The link expires in 24 hours. If you didn't sign up, ignore this email.</p>`,
  });
}

// Sent instead of a link when someone registers an address that already has a
// verified account, so the register form gives the same answer for every email.
export async function sendExistingAccountNotice(user: { email: string; name: string }) {
  const forgot = `${getEnv().APP_URL}/authorization/forgot-password`;

  await sendEmail({
    to: user.email,
    subject: "Someone tried to sign up to Jelaksy with your email",
    text: `Hi,\n\nSomeone tried to create a Jelaksy account with this email address, which already has an account.\n\nIf this was you, log in, or reset your password here:\n${forgot}\n\nIf it wasn't you, you can ignore this email. Nothing about your account changed.`,
    html: `<p>Hi,</p><p>Someone tried to create a Jelaksy account with this email address, which already has an account.</p><p>If this was you, log in, or <a href="${forgot}">reset your password</a>.</p><p>If it wasn't you, you can ignore this email. Nothing about your account changed.</p>`,
  });
}

// For the verify page: the account the link belongs to, or null if the link is
// unknown, expired, or its account is already verified. Uses nothing up.
// The masked email lets the reader notice a link to someone else's account.
export async function findVerificationTarget(token: string) {
  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { expiresAt: true, user: { select: { name: true, email: true, emailVerified: true } } },
  });

  if (!record || record.expiresAt.getTime() < Date.now() || record.user.emailVerified) {
    return null;
  }

  return { name: record.user.name, maskedEmail: maskEmail(record.user.email) };
}

// Uses the token up, sets the password (and the name, which whoever registered
// first may have typed), marks the email verified and returns the user id with
// the new sessionVersion to sign the session with.
// Null for an unknown or expired token, an already-verified account (those go
// through password reset), or a token another request used first.
export async function completeVerification(
  token: string,
  passwordHash: string,
  name: string
) {
  return prisma.$transaction(async (tx) => {
    const record = await tx.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, userId: true, expiresAt: true, user: { select: { emailVerified: true } } },
    });

    if (!record) {
      return null;
    }

    if (record.expiresAt.getTime() < Date.now() || record.user.emailVerified) {
      await tx.emailVerificationToken.deleteMany({ where: { id: record.id } });
      return null;
    }

    // User row before token rows, as in the OAuth takeover (see lockUserRow).
    await lockUserRow(tx, record.userId);

    // The row lock makes a concurrent use of the same token see count 0.
    const { count } = await tx.emailVerificationToken.deleteMany({ where: { id: record.id } });

    if (count !== 1) {
      return null;
    }

    const sessionVersion = await applyNewPassword(tx, record.userId, passwordHash, { name });

    return { userId: record.userId, sessionVersion };
  });
}

// True if a link was issued within the cooldown, so resend can be refused.
export async function wasVerificationRecentlySent(userId: number) {
  const recent = await prisma.emailVerificationToken.findFirst({
    where: {
      userId,
      createdAt: { gt: new Date(Date.now() - RESEND_COOLDOWN_MS) },
    },
    select: { id: true },
  });

  return recent !== null;
}
