import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PlanetMark from "@/components/objects";
import { LINK_BROWSER_COOKIE, findOAuthLinkTarget } from "@/lib/oauth";
import LinkProviderForm from "./LinkProviderForm";

type LinkProviderPageProps = {
	searchParams: Promise<{ token?: string | string[] }>;
};

// Opened from the emailed link. Rendering it uses nothing up; the form's POST
// does, so link scanners can't confirm on the owner's behalf.
export default async function LinkProviderPage({ searchParams }: LinkProviderPageProps) {
	const params = await searchParams;
	const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";
	const browserNonce = (await cookies()).get(LINK_BROWSER_COOKIE)?.value;
	const target = token ? await findOAuthLinkTarget(token, browserNonce) : null;

	if (!target) {
		redirect("/authorization?error=oauth_link_invalid");
	}

	return (
		<main className="authorization-page">
			<div className="authorization-glow" aria-hidden="true" />
			<Link className="brand authorization-brand" href="/" aria-label="Jelaksy home">
				<PlanetMark />
				<span>Jelaksy</span>
			</Link>
			<Link className="authorization-home" href="/">Home</Link>

			<section className="authorization-panel" aria-labelledby="link-provider-title">
				<span className="eyebrow"><i /> Confirm sign-in method</span>
				{target.status === "wrong_browser" ? (
					<>
						<h1 id="link-provider-title">Open this in the browser you signed in with</h1>
						<p className="authorization-intro">
							This link only works in the browser where you chose &quot;Continue with {target.label}&quot;. Open it there,
							or sign in with {target.label} again in this browser to get a new link. If you didn&apos;t try to sign
							in with {target.label}, ignore the email; nothing changes.
						</p>
					</>
				) : (
					<>
						<h1 id="link-provider-title">Connect {target.label}?</h1>
						<p className="authorization-intro">
							Someone tried to sign in
							{target.handle ? <> with the {target.label} account <strong>{target.handle}</strong></> : <> with {target.label}</>}{" "}
							as <strong>{target.maskedEmail}</strong>. Connect it only if that was you: it will then be able to sign
							in to your account. If it wasn&apos;t you, close this page; nothing changes.
						</p>

						<LinkProviderForm token={token} label={target.label} />
					</>
				)}
			</section>
		</main>
	);
}
