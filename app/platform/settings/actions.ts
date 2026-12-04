"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { NameSchema } from "@/lib/password";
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
