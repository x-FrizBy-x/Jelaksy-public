"use client";

import { useActionState } from "react";
import { registerUser, loginUser, type AuthState } from "./actions";

const initialState: AuthState = {};

export default function AuthForm({ isRegistering }: { isRegistering: boolean }) {
	const [state, formAction, pending] = useActionState(
		isRegistering ? registerUser : loginUser,
		initialState
	);

	return (
		<form className="authorization-form" action={formAction}>
			{isRegistering && <>
				<label htmlFor="name">Name</label>
				<input id="name" name="name" type="text" placeholder="Your name" autoComplete="name" defaultValue={state.values?.name} />
			</>}
			<label htmlFor="email">Email address</label>
			<input id="email" name="email" type="email" placeholder="you@example.com" autoComplete="email" defaultValue={state.values?.email} />
			{/* Registering asks only for name and email; the password is chosen on the emailed link's page. */}
			{!isRegistering && <>
				<label htmlFor="password">Password</label>
				<input id="password" name="password" type="password" placeholder="Enter your password" autoComplete="current-password" />
				<a className="authorization-forgot" href="/authorization/forgot-password">Forgot password?</a>
			</>}
			<p role="alert" aria-live="polite" className="authorization-error">{state.error}</p>
			<button className="button button-primary authorization-submit" type="submit" disabled={pending}>{isRegistering ? "Continue" : "Log in"}</button>
		</form>
	);
}
