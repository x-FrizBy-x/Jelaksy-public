import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { setSessionCookie } from "@/lib/session";
import {
  fetchOAuthProfile,
  findOrCreateOAuthUser,
  isOAuthProvider,
  sendProviderLinkedNotice,
  type OAuthSignIn,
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

  let signIn: OAuthSignIn | null = null;
  let failed = false;
  let unavailable = false;

  try {
    const profile = await fetchOAuthProfile(provider, code, codeVerifier);

    if (profile) {
      signIn = await findOrCreateOAuthUser(provider, profile);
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

  if (signIn === null) {
    redirect("/authorization?error=oauth_email_unverified");
  }

  const { notifyEmail } = signIn;
  if (notifyEmail) {
    after(() =>
      sendProviderLinkedNotice(provider, notifyEmail).catch((error) => {
        console.error(`Failed to send the ${provider} link notice`, error);
      })
    );
  }

  await setSessionCookie(signIn.userId);

  redirect("/platform");
}
