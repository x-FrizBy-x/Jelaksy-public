"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { setSessionCookie } from "@/lib/session";
import { completeVerification } from "@/lib/email-verification";
import { completePasswordReset, handlePasswordResetRequest } from "@/lib/password-reset";
import { handleRegistration, resendVerificationLink } from "@/lib/registration";
import { LINK_BROWSER_COOKIE, confirmOAuthLink, type OAuthLinkResult } from "@/lib/oauth";
import {
  DUMMY_PASSWORD_HASH,
  NameSchema,
  PasswordFieldsSchema,
  hashPassword,
} from "@/lib/password";
import { redirect } from "next/navigation";
import {
  clearLoginFailures,
  isLoginThrottled,
  isThrottled,
  recordAttempt,
  recordLoginFailure,
} from "@/lib/login-throttle";

// `values` echoes non-secret fields back so React's post-action form reset
// doesn't wipe them on a validation error.
export type AuthState = {
  error?: string;
  values?: { name?: string; email?: string };
};

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Please fill in all fields.")
  .pipe(z.email("Please enter a valid email address."));

const RegisterSchema = z.object({ name: NameSchema, email: EmailSchema });

const TOO_MANY = "Too many requests. Please try again in a few minutes.";

async function getClientIp() {
  const headerList = await headers();

  return (
    headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headerList.get("x-real-ip") ||
    "unknown"
  );
}

// Work that would reveal whether an address has an account runs after the
// response, so every address gets the same answer in the same time.
function afterResponse(label: string, task: () => Promise<void>) {
  after(() =>
    task().catch((error) => {
      console.error(label, error);
    })
  );
}

const checkEmailPath = (email: string) =>
  `/authorization/check-email?email=${encodeURIComponent(email)}`;

export async function registerUser(
  _prevState: AuthState,
  formData: FormData
): Promise<AuthState> {
  const raw = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
  };
  const values = { name: raw.name, email: raw.email };
  const parsed = RegisterSchema.safeParse(raw);

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message, values };
  }

  const { name, email } = parsed.data;
  const ip = await getClientIp();

  if (await isThrottled("register", email, ip)) {
    return { error: TOO_MANY, values };
  }

  await recordAttempt("register", email, ip);

  afterResponse("Registration failed", () => handleRegistration({ name, email }));

  redirect(checkEmailPath(email));
}

export async function loginUser(
  _prevState: AuthState,
  formData: FormData
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");

  const values = { email };

  if (!email || !password) {
    return { error: "Please enter your email and password.", values };
  }

  const ip = await getClientIp();

  if (await isLoginThrottled(email, ip)) {
    return {
      error: "Too many failed attempts. Please try again in a few minutes.",
      values,
    };
  }

  const user = await prisma.user.findUnique({ where: { email } });

  const passwordMatches = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH
  );

  if (!user || !user.passwordHash || !passwordMatches) {
    await recordLoginFailure(email, ip);
    return { error: "Invalid email or password.", values };
  }

  await clearLoginFailures(email);

  // Only accounts from before email-only signup can get here unverified.
  // Only reveal this after the password was right.
  if (!user.emailVerified) {
    redirect(checkEmailPath(email));
  }

  // The version from the same row as the password just checked, so a reset
  // that lands during the bcrypt compare still ends this session.
  await setSessionCookie(user.id, user.sessionVersion);

  redirect("/platform");
}

export type MessageState = { message?: string; error?: string };

// Same answer whether or not the address exists or needs a link, so it can't
// be used to probe for accounts.
export async function resendVerification(
  _prevState: MessageState,
  formData: FormData
): Promise<MessageState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const generic = {
    message: "If that address needs verification, we've sent a new link.",
  };

  if (!email) {
    return generic;
  }

  const ip = await getClientIp();

  if (await isThrottled("resend", email, ip)) {
    return { message: TOO_MANY };
  }

  await recordAttempt("resend", email, ip);

  afterResponse("Failed to resend verification email", () => resendVerificationLink(email));

  return generic;
}

export type PasswordFormState = { error?: string; values?: { name?: string } };

function parsePasswordFields(formData: FormData) {
  return PasswordFieldsSchema.safeParse({
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirm-password") ?? ""),
  });
}

// The POST from the emailed link's page (/authorization/verify), so a
// prefetched or scanned GET of the link can't use the token up. Fields are
// checked before the token, so a typo doesn't cost the link.
export async function completeSignup(
  _prevState: PasswordFormState,
  formData: FormData
): Promise<PasswordFormState> {
  const token = String(formData.get("token") ?? "");
  const rawName = String(formData.get("name") ?? "");
  const values = { name: rawName };

  if (!token) {
    redirect("/authorization?error=verify_invalid");
  }

  const name = NameSchema.safeParse(rawName);

  if (!name.success) {
    return { error: name.error.issues[0].message, values };
  }

  const fields = parsePasswordFields(formData);

  if (!fields.success) {
    return { error: fields.error.issues[0].message, values };
  }

  const result = await completeVerification(
    token,
    await hashPassword(fields.data.password),
    name.data
  );

  if (result === null) {
    redirect("/authorization?error=verify_invalid");
  }

  await setSessionCookie(result.userId, result.sessionVersion);

  redirect("/platform");
}

export async function requestPasswordReset(
  _prevState: MessageState,
  formData: FormData
): Promise<MessageState> {
  const parsed = EmailSchema.safeParse(String(formData.get("email") ?? ""));

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const email = parsed.data;
  const ip = await getClientIp();

  if (await isThrottled("reset", email, ip)) {
    return { error: TOO_MANY };
  }

  await recordAttempt("reset", email, ip);

  afterResponse("Failed to send password reset email", () =>
    handlePasswordResetRequest(email)
  );

  return {
    message: "If an account uses that address, we've sent a reset link. It expires in 1 hour.",
  };
}

// Sets the new password and ends every session, including this browser's;
// the user then logs in with the new password.
export async function resetPassword(
  _prevState: PasswordFormState,
  formData: FormData
): Promise<PasswordFormState> {
  const token = String(formData.get("token") ?? "");

  if (!token) {
    redirect("/authorization/forgot-password?error=reset_invalid");
  }

  const fields = parsePasswordFields(formData);

  if (!fields.success) {
    return { error: fields.error.issues[0].message };
  }

  const result = await completePasswordReset(token, await hashPassword(fields.data.password));

  if (result === null) {
    redirect("/authorization/forgot-password?error=reset_invalid");
  }

  await clearLoginFailures(result.email);
  (await cookies()).delete("session");

  redirect(
    `/authorization?notice=${result.removedProviderLinks > 0 ? "password_reset_unlinked" : "password_reset"}`
  );
}

export async function logoutUser() {
  const cookieStore = await cookies();

  cookieStore.delete("session");

  redirect("/authorization");
}

export type LinkProviderState = { error?: string };

// The POST from the link-provider page: uses the emailed token up and adds the
// Google/GitHub sign-in. It signs no one in; the user then signs in with it.
export async function confirmProviderLink(
  _prevState: LinkProviderState,
  formData: FormData
): Promise<LinkProviderState> {
  const token = String(formData.get("token") ?? "");

  if (!token) {
    redirect("/authorization?error=oauth_link_invalid");
  }

  let result: OAuthLinkResult;
  try {
    const browserNonce = (await cookies()).get(LINK_BROWSER_COOKIE)?.value;
    result = await confirmOAuthLink(token, browserNonce);
  } catch (error) {
    // Nothing was committed, so the same link can be tried again.
    console.error("Failed to confirm a provider link", error);
    return { error: "Something went wrong. Please try again." };
  }

  if (result.status === "invalid") {
    redirect("/authorization?error=oauth_link_invalid");
  }

  if (result.status === "wrong_browser") {
    return { error: "Open this link in the browser you signed in with." };
  }

  if (result.status === "linked_elsewhere") {
    redirect("/authorization?error=oauth_link_elsewhere");
  }

  redirect(`/authorization?notice=oauth_linked_${result.provider}`);
}
