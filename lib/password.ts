import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Prisma } from "@/app/generated/prisma/client";

// Server-only (pulls in bcrypt); client components must not import this file.

const BCRYPT_COST = 12;

// Precomputed hash of a throwaway string at the same cost as real hashes;
// compared against when the email is unknown so both login failure paths cost
// one bcrypt round.
export const DUMMY_PASSWORD_HASH =
  "$2b$12$bx2LmbbFl2eAQQv0xABtXeGse8kt7om/hyh7JdwD913ctU3lEptoK";

export const NameSchema = z.string().trim().min(1, "Please fill in all fields.").max(100);

export const PasswordFieldsSchema = z
  .object({
    password: z
      .string()
      .min(1, "Please fill in all fields.")
      .min(8, "Password must be at least 8 characters.")
      // bcrypt ignores everything past 72 bytes, not characters.
      .refine((value) => new TextEncoder().encode(value).length <= 72, {
        message: "Password must be at most 72 bytes.",
      }),
    confirmPassword: z.string().min(1, "Please fill in all fields."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);

// Runs inside the transaction that used up a verify or reset token. Setting a
// password proves inbox control, so the email counts as verified; the bumped
// sessionVersion signs out every existing session, and all outstanding links
// for the user stop working. Returns the new sessionVersion.
export async function applyNewPassword(
  tx: Prisma.TransactionClient,
  userId: number,
  passwordHash: string,
  extra: { name?: string } = {}
) {
  await tx.user.updateMany({
    where: { id: userId, emailVerified: null },
    data: { emailVerified: new Date() },
  });
  const { sessionVersion } = await tx.user.update({
    where: { id: userId },
    data: { passwordHash, sessionVersion: { increment: 1 }, ...extra },
    select: { sessionVersion: true },
  });
  await tx.emailVerificationToken.deleteMany({ where: { userId } });
  await tx.passwordResetToken.deleteMany({ where: { userId } });

  return sessionVersion;
}
