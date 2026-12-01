import Link from "next/link";
import { redirect } from "next/navigation";
import PlanetMark from "@/components/objects";
import { isPasswordResetTokenUsable } from "@/lib/password-reset";
import SetPasswordForm from "../SetPasswordForm";

type ResetPasswordPageProps = {
	searchParams: Promise<{ token?: string | string[] }>;
};

// Opened from the emailed reset link. Signed-in users can use it too; the
// reset ends their session along with every other one.
export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
	const params = await searchParams;
	const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";

	if (!token || !(await isPasswordResetTokenUsable(token))) {
		redirect("/authorization/forgot-password?error=reset_invalid");
	}

	return (
		<main className="authorization-page">
			<div className="authorization-glow" aria-hidden="true" />
			<Link className="brand authorization-brand" href="/" aria-label="Jelaksy home">
				<PlanetMark />
				<span>Jelaksy</span>
			</Link>
			<Link className="authorization-home" href="/">Home</Link>

			<section className="authorization-panel" aria-labelledby="reset-title">
				<span className="eyebrow"><i /> Account recovery</span>
				<h1 id="reset-title">New password</h1>
				<p className="authorization-intro">This signs you out everywhere. You&apos;ll log in with the new password.</p>

				<SetPasswordForm mode="reset" token={token} />

				<p className="authorization-register"><Link href="/authorization">Back to log in</Link></p>
			</section>
		</main>
	);
}
