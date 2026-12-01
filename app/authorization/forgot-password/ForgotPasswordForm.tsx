"use client";

import { useActionState } from "react";
import { requestPasswordReset, type MessageState } from "../actions";

const initialState: MessageState = {};

export default function ForgotPasswordForm() {
	const [state, formAction, pending] = useActionState(requestPasswordReset, initialState);

	return (
		<form className="authorization-form" action={formAction}>
			<label htmlFor="email">Email address</label>
			<input id="email" name="email" type="email" placeholder="you@example.com" autoComplete="email" />
			{state.message
				? <p role="status" aria-live="polite" className="authorization-notice">{state.message}</p>
				: <p role="alert" aria-live="polite" className="authorization-error">{state.error}</p>}
			<button className="button button-primary authorization-submit" type="submit" disabled={pending}>Send reset link</button>
		</form>
	);
}
