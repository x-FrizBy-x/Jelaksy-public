import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { setSessionCookie } from "@/lib/session";
import { hashToken, newToken } from "@/lib/email-verification";
import {
  fetchOAuthProfile,
  findOrCreateOAuthUser,
  isOAuthProvider,
  LINK_BROWSER_COOKIE,
  LINK_REQUEST_TTL_MS,
  requestOAuthLink,
  type OAuthResolution,
} from "@/lib/oauth";

export async function GET(
  request: Request,
  ctx: { params: Promise<{ provider: string }> }
) {
  const { provider } = await ctx.params;

  if (!isOAuthProvider(provider)) {
    redirect("/authorization?error=oauth_unavailable");
  }

  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const cookieStore = await cookies();
  const storedState = cookieStore.get(`oauth_state_${provider}`)?.value;
  const codeVerifier = cookieStore.get(`oauth_verifier_${provider}`)?.value;

  cookieStore.delete(`oauth_state_${provider}`);
  cookieStore.delete(`oauth_verifier_${provider}`);

  if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
    redirect("/authorization?error=oauth_failed");
  }

  let resolution: OAuthResolution | null = null;
  let account = { providerAccountId: "", handle: null as string | null };
  let failed = false;
  let unavailable = false;

  try {
    const profile = await fetchOAuthProfile(provider, code, codeVerifier);

    if (profile) {
      account = { providerAccountId: profile.providerAccountId, handle: profile.handle };
      resolution = await findOrCreateOAuthUser(provider, profile);
    } else {
      unavailable = true;
    }
  } catch (error) {
    console.error(`OAuth callback failed for ${provider}`, error);
    failed = true;
  }

  // redirect() throws, so it stays outside the try block.
  if (failed) {
    redirect("/authorization?error=oauth_failed");
  }

  if (unavailable) {
    redirect("/authorization?error=oauth_unavailable");
  }

  if (!resolution || resolution.kind === "email_unverified") {
    redirect("/authorization?error=oauth_email_unverified");
  }

  if (resolution.kind === "confirm_link") {
    // The account's owner confirms from their inbox, in this browser, before
    // anything is linked. One cookie serves every pending request it started.
    const nonce = cookieStore.get(LINK_BROWSER_COOKIE)?.value ?? newToken();
    cookieStore.set(LINK_BROWSER_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: LINK_REQUEST_TTL_MS / 1000,
    });
    const owner = { userId: resolution.userId, email: resolution.email };
    after(() =>
      requestOAuthLink(provider, account, owner, hashToken(nonce)).catch((error) => {
        console.error(`Failed to send the ${provider} link confirmation`, error);
      })
    );
    redirect("/authorization?notice=oauth_link_sent");
  }

  await setSessionCookie(resolution.userId, resolution.sessionVersion);

  redirect("/platform");
}
