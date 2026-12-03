import Link from "next/link";
import { redirect } from "next/navigation";
import PlanetMark from "@/components/objects";
import { findVerificationTarget } from "@/lib/email-verification";
import SetPasswordForm from "../SetPasswordForm";

type VerifyPageProps = {
	searchParams: Promise<{ token?: string | string[] }>;
};

// Opened from the emailed link. Rendering it uses nothing up; the form's POST
// does, so link scanners can't consume the token.
export default async function VerifyEmailPage({ searchParams }: VerifyPageProps) {
	const params = await searchParams;
	const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";
	const target = token ? await findVerificationTarget(token) : null;

	if (!target) {
		redirect("/authorization?error=verify_invalid");
	}

	return (
		<main className="authorization-page">
			<div className="authorization-glow" aria-hidden="true" />
			<Link className="brand authorization-brand" href="/" aria-label="Jelaksy home">
				<PlanetMark />
				<span>Jelaksy</span>
			</Link>
			<Link className="authorization-home" href="/">Home</Link>

			<section className="authorization-panel" aria-labelledby="verify-title">
				<span className="eyebrow"><i /> Last step</span>
				<h1 id="verify-title">Choose a password</h1>
				<p className="authorization-intro">
					Setting up the account for <strong>{target.maskedEmail}</strong>. Your email is confirmed once you set a password. Check your name too.
					If that isn&apos;t your email, close this page.
				</p>

				<SetPasswordForm mode="signup" token={token} name={target.name} />
			</section>
		</main>
	);
}
