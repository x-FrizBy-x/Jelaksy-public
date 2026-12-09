"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { NameSchema, lockUserRow } from "@/lib/password";
import { OAUTH_PROVIDER_LABELS, isOAuthProvider } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, setSessionCookie } from "@/lib/session";

export type SettingsState = { message?: string; error?: string };

// Every action re-checks the session: a server action is a public endpoint,
// and the page that rendered the form proves nothing.

export async function updateName(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const user = await getCurrentUser();
  if (!user) redirect("/authorization");

  const name = NameSchema.safeParse(formData.get("name"));
  if (!name.success) {
    return { error: "Enter a name between 1 and 100 characters." };
  }

  await prisma.user.update({ where: { id: user.id }, data: { name: name.data } });
  // The shell (layout) shows the name too.
  revalidatePath("/platform", "layout");
  return { message: "Name saved." };
}

// Bumping sessionVersion invalidates every session, this one included; the
// fresh cookie keeps the current browser signed in.
export async function signOutOtherSessions(): Promise<SettingsState> {
  const user = await getCurrentUser();
  if (!user) redirect("/authorization");

  const { sessionVersion } = await prisma.user.update({
    where: { id: user.id },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  await setSessionCookie(user.id, sessionVersion);
  return { message: "Signed out of every other device." };
}

// Removes a Google or GitHub sign-in, keeping at least one way in. It also
// ends every other session (this browser stays signed in): if someone else
// linked the provider, removing it alone would leave their session alive.
export async function unlinkProvider(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const user = await getCurrentUser();
  if (!user) redirect("/authorization");

  const provider = String(formData.get("provider") ?? "");
  if (!isOAuthProvider(provider)) {
    return { error: "Unknown sign-in method." };
  }
  const label = OAUTH_PROVIDER_LABELS[provider];

  const result = await prisma.$transaction(async (tx) => {
    // Serialises concurrent unlinks, so two can't each leave the other as
    // the last method and remove it.
    await lockUserRow(tx, user.id);

    const account = await tx.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true, oauthAccounts: { select: { provider: true } } },
    });
    if (!account || !account.oauthAccounts.some((a) => a.provider === provider)) {
      return "not_linked" as const;
    }
    // Every row for this provider goes, so count only the other providers.
    if (!account.passwordHash && !account.oauthAccounts.some((a) => a.provider !== provider)) {
      return "last_method" as const;
    }

    await tx.oAuthAccount.deleteMany({ where: { userId: user.id, provider } });
    // A pending confirmation for this provider must not bring it back.
    await tx.oAuthLinkRequest.deleteMany({ where: { userId: user.id, provider } });
    const { sessionVersion } = await tx.user.update({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    return sessionVersion;
  });

  if (result === "not_linked") {
    return { error: `${label} isn't connected to your account.` };
  }
  if (result === "last_method") {
    return { error: `${label} is your only way to sign in. Set a password first.` };
  }

  await setSessionCookie(user.id, result);
  revalidatePath("/platform/settings");
  return { message: `${label} removed. Every other device was signed out.` };
}

export async function deleteAccount(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const user = await getCurrentUser();
  if (!user) redirect("/authorization");

  const confirmation = String(formData.get("confirm") ?? "").trim().toLowerCase();
  if (confirmation !== user.email.toLowerCase()) {
    return { error: "Type your email address exactly to confirm." };
  }

  // Projects, chat usage, OAuth links and tokens cascade (prisma/schema.prisma).
  await prisma.user.delete({ where: { id: user.id } });
  (await cookies()).delete("session");
  redirect("/authorization?notice=account_deleted");
}
