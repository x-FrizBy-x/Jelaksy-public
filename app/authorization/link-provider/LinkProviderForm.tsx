"use client";

import { useActionState } from "react";
import { confirmProviderLink, type LinkProviderState } from "../actions";

const initialState: LinkProviderState = {};

export default function LinkProviderForm({ token, label }: { token: string; label: string }) {
	const [state, formAction, pending] = useActionState(confirmProviderLink, initialState);

	return (
		<form className="authorization-form" action={formAction}>
			<input type="hidden" name="token" value={token} />
			<p role="alert" aria-live="polite" className="authorization-error">{state.error}</p>
			<button className="button button-primary authorization-submit" type="submit" disabled={pending}>
				{pending ? "Connecting..." : `Connect ${label}`}
			</button>
		</form>
	);
}
