import Link from "next/link";
import PlanetMark from "@/components/objects";
import ForgotPasswordForm from "./ForgotPasswordForm";

type ForgotPasswordPageProps = {
	searchParams: Promise<{ error?: string | string[] }>;
};

const errorMessages: Record<string, string> = {
	reset_invalid: "That reset link is invalid or has expired. Request a new one.",
};

export default async function ForgotPasswordPage({ searchParams }: ForgotPasswordPageProps) {
	const params = await searchParams;
	const errorCode = Array.isArray(params.error) ? params.error[0] : params.error;
	const pageError = errorCode ? errorMessages[errorCode] : undefined;

	return (
		<main className="authorization-page">
			<div className="authorization-glow" aria-hidden="true" />
			<Link className="brand authorization-brand" href="/" aria-label="Jelaksy home">
				<PlanetMark />
				<span>Jelaksy</span>
			</Link>
			<Link className="authorization-home" href="/">Home</Link>

			<section className="authorization-panel" aria-labelledby="forgot-title">
				<span className="eyebrow"><i /> Account recovery</span>
				<h1 id="forgot-title">Reset password</h1>
				<p className="authorization-intro">Enter your email and we&apos;ll send you a link to choose a new password.</p>

				{pageError && <p role="alert" className="authorization-error">{pageError}</p>}

				<ForgotPasswordForm />

				<p className="authorization-register"><Link href="/authorization">Back to log in</Link></p>
			</section>
		</main>
	);
}
