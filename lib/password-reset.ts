import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { maskEmail, sendEmail } from "@/lib/email";
import { hashToken, newToken } from "@/lib/email-verification";
import { applyNewPassword, lockUserRow } from "@/lib/password";

export const RESET_TTL_MS = 60 * 60 * 1000;
export const RESET_COOLDOWN_MS = 60 * 1000;

// Issues a fresh link and invalidates any earlier ones for the user.
export async function sendPasswordResetEmail(user: { id: number; email: string; name: string }) {
  const token = newToken();

  const stored = await prisma.$transaction(async (tx) => {
    // User row before token rows, and one send at a time per user, so a
    // parallel send can't leave two live links (see lockUserRow).
    if (!(await lockUserRow(tx, user.id))) return false;

    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    return true;
  });

  // The account was deleted in the meantime.
  if (!stored) return;

  const link = `${getEnv().APP_URL}/authorization/reset-password?token=${token}`;

  await sendEmail({
    to: user.email,
    subject: "Reset your Jelaksy password",
    text: `Hi,\n\nChoose a new password here:\n${link}\n\nThe link expires in 1 hour. If you didn't ask for this, ignore this email; your password stays the same.`,
    html: `<p>Hi,</p><p><a href="${link}">Choose a new password</a>.</p><p>The link expires in 1 hour. If you didn't ask for this, ignore this email; your password stays the same.</p>`,
  });
}

export async function wasResetRecentlySent(userId: number) {
  const recent = await prisma.passwordResetToken.findFirst({
    where: { userId, createdAt: { gt: new Date(Date.now() - RESET_COOLDOWN_MS) } },
    select: { id: true },
  });

  return recent !== null;
}

// Runs after the response (via after()), so the answer and its timing are the
// same whether or not the address has an account. Unverified and OAuth-only
// accounts get a link too: it proves the inbox, like the verify link.
export async function handlePasswordResetRequest(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true },
  });

  if (!user || (await wasResetRecentlySent(user.id))) {
    return;
  }

  await sendPasswordResetEmail(user);
}

// For the reset page: the account the link belongs to (masked email, so the
// reader can notice a link to someone else's account), or null if the link is
// unknown or expired. Uses nothing up.
export async function findPasswordResetTarget(token: string) {
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { expiresAt: true, user: { select: { email: true } } },
  });

  if (!record || record.expiresAt.getTime() < Date.now()) {
    return null;
  }

  return { maskedEmail: maskEmail(record.user.email) };
}

// Uses the token up and sets the password, which also verifies the email and
// signs out every session. Google/GitHub links never approved from this inbox
// (made by a takeover or by creating the account) are removed: someone holding
// a stale copy of the address may have made them. Null for an unknown or
// expired token, or one another request used first.
export async function completePasswordReset(token: string, passwordHash: string) {
  return prisma.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, userId: true, expiresAt: true, user: { select: { email: true } } },
    });

    if (!record) {
      return null;
    }

    if (record.expiresAt.getTime() < Date.now()) {
      await tx.passwordResetToken.deleteMany({ where: { id: record.id } });
      return null;
    }

    // User row before token rows, as in the OAuth takeover (see lockUserRow).
    await lockUserRow(tx, record.userId);

    // The row lock makes a concurrent use of the same token see count 0.
    const { count } = await tx.passwordResetToken.deleteMany({ where: { id: record.id } });

    if (count !== 1) {
      return null;
    }

    await applyNewPassword(tx, record.userId, passwordHash);
    const removed = await tx.oAuthAccount.deleteMany({
      where: { userId: record.userId, inboxConfirmed: false },
    });

    return {
      userId: record.userId,
      email: record.user.email,
      removedProviderLinks: removed.count,
    };
  });
}
