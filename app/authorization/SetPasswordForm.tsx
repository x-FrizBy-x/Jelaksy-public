"use client";

import { useActionState } from "react";
import { completeSignup, resetPassword, type PasswordFormState } from "./actions";

const initialState: PasswordFormState = {};

type SetPasswordFormProps = {
	mode: "signup" | "reset";
	token: string;
	// Signup only: the name the account was registered with, editable here.
	name?: string;
};

export default function SetPasswordForm({ mode, token, name }: SetPasswordFormProps) {
	const [state, formAction, pending] = useActionState(
		mode === "signup" ? completeSignup : resetPassword,
		initialState
	);

	return (
		<form className="authorization-form" action={formAction}>
			<input type="hidden" name="token" value={token} />
			{mode === "signup" && <>
				<label htmlFor="name">Name</label>
				<input id="name" name="name" type="text" autoComplete="name" defaultValue={state.values?.name ?? name} />
			</>}
			<label htmlFor="password">{mode === "signup" ? "Password" : "New password"}</label>
			<input id="password" name="password" type="password" placeholder="At least 8 characters" autoComplete="new-password" />
			<label htmlFor="confirm-password">Confirm password</label>
			<input id="confirm-password" name="confirm-password" type="password" placeholder="Confirm your password" autoComplete="new-password" />
			<p role="alert" aria-live="polite" className="authorization-error">{state.error}</p>
			<button className="button button-primary authorization-submit" type="submit" disabled={pending}>
				{mode === "signup" ? "Set password and sign in" : "Change password"}
			</button>
		</form>
	);
}
