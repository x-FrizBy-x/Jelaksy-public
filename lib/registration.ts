import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { claimOnce } from "@/lib/login-throttle";
import {
  sendExistingAccountNotice,
  sendVerificationEmail,
  wasVerificationRecentlySent,
} from "@/lib/email-verification";

// Both run after the response (via after()), so the register and resend forms
// answer the same way, in the same time, for every address.

// A new address gets an account with no password and a verify link (the
// password is chosen on the link's page). An unverified address only gets a
// fresh link; nothing about the account changes, so whoever registered it
// first can't swap anything under the real owner. A verified address gets a
// notice instead, at most once per throttle window.
export async function handleRegistration({ name, email }: { name: string; email: string }) {
  try {
    const user = await prisma.user.create({
      data: { name, email },
      select: { id: true, email: true, name: true },
    });

    await sendVerificationEmail(user);
    return;
  } catch (error) {
    // Unique constraint on email: also covers concurrent signups.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      throw error;
    }
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, emailVerified: true },
  });

  if (!existing) {
    return;
  }

  if (existing.emailVerified) {
    if (await claimOnce(`notice:email:${email}`)) {
      await sendExistingAccountNotice(existing);
    }
    return;
  }

  if (!(await wasVerificationRecentlySent(existing.id))) {
    await sendVerificationEmail(existing);
  }
}

export async function resendVerificationLink(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, emailVerified: true },
  });

  if (!user || user.emailVerified || (await wasVerificationRecentlySent(user.id))) {
    return;
  }

  await sendVerificationEmail(user);
}
