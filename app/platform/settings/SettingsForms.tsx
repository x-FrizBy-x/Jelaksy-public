"use client";

import { useActionState, useState } from "react";
import {
  deleteAccount,
  signOutOtherSessions,
  updateName,
  type SettingsState,
} from "./actions";
import styles from "./Settings.module.css";

function Status({ state }: { state: SettingsState }) {
  if (state.error) return <p className={styles.error} role="alert">{state.error}</p>;
  if (state.message) return <p className={styles.success} role="status">{state.message}</p>;
  return null;
}

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(updateName, {});
  const [value, setValue] = useState(name);
  const unchanged = value.trim() === name || value.trim() === "";

  return (
    <form action={action} className={styles.form}>
      <label htmlFor="settings-name">Name</label>
      <div className={styles.inline}>
        <input
          id="settings-name"
          name="name"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={100}
          autoComplete="name"
          required
        />
        <button className={styles.primaryButton} type="submit" disabled={pending || unchanged}>
          {pending ? "Saving..." : "Save"}
        </button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function SignOutOthersForm() {
  const [state, action, pending] = useActionState(signOutOtherSessions, {});

  return (
    <form action={action} className={styles.row}>
      <div>
        <strong>Sign out of other devices</strong>
        <p>Ends every other session. You stay signed in here.</p>
        <Status state={state} />
      </div>
      <button className={styles.secondaryButton} type="submit" disabled={pending}>
        {pending ? "Signing out..." : "Sign out others"}
      </button>
    </form>
  );
}

export function DeleteAccountForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(deleteAccount, {});
  const [confirm, setConfirm] = useState("");
  const matches = confirm.trim().toLowerCase() === email.toLowerCase();

  return (
    <form action={action} className={styles.form}>
      <label htmlFor="delete-confirm">
        Type <strong>{email}</strong> to confirm
      </label>
      <div className={styles.inline}>
        <input
          id="delete-confirm"
          name="confirm"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button className={styles.dangerButton} type="submit" disabled={pending || !matches}>
          {pending ? "Deleting..." : "Delete account"}
        </button>
      </div>
      <Status state={state} />
    </form>
  );
}
