import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PLAN_LIMITS } from "@/lib/plans";
import { getChatUsage } from "@/lib/rate-limit";
import PlanIcon from "@/components/PlanIcon";
import { DeleteAccountForm, NameForm, SignOutOthersForm, UnlinkProviderForm } from "./SettingsForms";
import styles from "./Settings.module.css";

export const metadata = { title: "Settings | Jelaksy" };

const providerLabels: Record<string, string> = { google: "Google", github: "GitHub" };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/authorization");

  const [account, projectCount, usage] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        createdAt: true,
        passwordHash: true,
        oauthAccounts: { select: { provider: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      },
    }),
    prisma.project.count({ where: { ownerId: user.id } }),
    getChatUsage(user.id, user.plan),
  ]);
  if (!account) redirect("/authorization");

  // The server action enforces this too; here it only disables the button.
  // Removing a provider removes all of its rows, so only other providers count.
  const isLastMethod = (provider: string) =>
    !account.passwordHash && !account.oauthAccounts.some((a) => a.provider !== provider);
  const { maxProjects } = PLAN_LIMITS[user.plan];
  const projectPercent = maxProjects === null ? null : Math.min(100, Math.round((projectCount / maxProjects) * 100));
  const chatPercent = Math.min(100, Math.round((usage.tokensUsed / usage.tokenBudget) * 100));
  const formatDate = (date: Date) =>
    date.toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" });
  // Relative, because the server's time zone is not the reader's.
  const formatIn = (minutes: number) =>
    minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const formatTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>ACCOUNT</p>
        <h1>Settings</h1>
        <p>Manage your profile, plan and how you sign in.</p>
      </header>

      <section className={styles.card} aria-labelledby="profile-title">
        <div className={styles.cardHead}>
          <h2 id="profile-title">Profile</h2>
          <p>How you appear in Jelaksy.</p>
        </div>
        <NameForm name={user.name} />
        <dl className={styles.facts}>
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Member since</dt>
            <dd>{formatDate(account.createdAt)}</dd>
          </div>
        </dl>
      </section>

      <section className={styles.card} id="plan" aria-labelledby="plan-title">
        <div className={styles.cardHead}>
          <h2 id="plan-title">Plan &amp; usage</h2>
          <p>What your plan includes and how much you have used.</p>
        </div>

        <div className={styles.planRow}>
          <PlanIcon plan={user.plan} className={styles.planIcon} />
          <div>
            <strong>{user.plan}</strong>
            <span>
              {maxProjects === null ? "Unlimited projects" : `Up to ${maxProjects} projects`} ·{" "}
              {PLAN_LIMITS[user.plan].chatMultiplier === 1
                ? "standard AI chat allowance"
                : `${PLAN_LIMITS[user.plan].chatMultiplier}x the AI chat allowance`}
            </span>
          </div>
          <Link className={styles.primaryLink} href="/pricing">
            {user.plan === "Ultra" ? "View plans" : "Upgrade"}
          </Link>
        </div>

        <div className={styles.meters}>
          <div className={styles.meter}>
            <div className={styles.meterLabel}>
              <span>Projects</span>
              <strong>
                {projectCount}
                {maxProjects === null ? "" : ` of ${maxProjects}`}
              </strong>
            </div>
            {projectPercent !== null && (
              <div className={styles.track} role="progressbar" aria-label="Projects used"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={projectPercent}>
                <span style={{ width: `${projectPercent}%` }} />
              </div>
            )}
            {maxProjects !== null && projectCount >= maxProjects && (
              <p className={styles.hint}>You have reached your plan&apos;s project limit.</p>
            )}
          </div>

          <div className={styles.meter}>
            <div className={styles.meterLabel}>
              <span>AI chat, last 6 hours</span>
              <strong>{chatPercent}%</strong>
            </div>
            <div className={styles.track} role="progressbar" aria-label="AI chat allowance used"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={chatPercent}>
              <span style={{ width: `${chatPercent}%` }} />
            </div>
            <p className={styles.hint}>
              {formatTokens(usage.tokensUsed)} of {formatTokens(usage.tokenBudget)} tokens ·{" "}
              {usage.requests} {usage.requests === 1 ? "message" : "messages"}
              {usage.freesInMinutes ? `. Allowance starts freeing up in ${formatIn(usage.freesInMinutes)}.` : "."}
            </p>
          </div>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="security-title">
        <div className={styles.cardHead}>
          <h2 id="security-title">Sign-in &amp; security</h2>
          <p>The ways you can sign in, and your active sessions.</p>
        </div>
        <ul className={styles.methods}>
          <li>
            <span className={styles.methodName}>Email and password</span>
            {account.passwordHash ? (
              <span className={styles.badgeOn}>Active</span>
            ) : (
              <span className={styles.badgeOff}>Not set</span>
            )}
          </li>
          {["google", "github"].map((provider) => {
            const linked = account.oauthAccounts.find((a) => a.provider === provider);
            return (
              <li key={provider}>
                <span className={styles.methodName}>{providerLabels[provider]}</span>
                {linked ? (
                  <span className={styles.methodActions}>
                    <span className={styles.badgeOn}>Connected {formatDate(linked.createdAt)}</span>
                    <UnlinkProviderForm
                      provider={provider}
                      label={providerLabels[provider]}
                      isLastMethod={isLastMethod(provider)}
                    />
                  </span>
                ) : (
                  <span className={styles.badgeOff}>Not connected</span>
                )}
              </li>
            );
          })}
        </ul>
        {!account.passwordHash && (
          <p className={styles.hint}>
            To add a password, use <Link href="/authorization/forgot-password">Forgot password</Link> with
            your email address.
            {account.oauthAccounts.length > 0 &&
              ["google", "github"].some(isLastMethod) &&
              " You need one before you can remove your only connected sign-in."}
          </p>
        )}
        <div className={styles.divider} />
        <SignOutOthersForm />
      </section>

      <section className={`${styles.card} ${styles.danger}`} aria-labelledby="danger-title">
        <div className={styles.cardHead}>
          <h2 id="danger-title">Delete account</h2>
          <p>
            Permanently deletes your account
            {projectCount === 0
              ? ""
              : projectCount === 1
                ? " and your project, with its roadmap and chat"
                : ` and all ${projectCount} projects, with their roadmaps and chats`}
            . This cannot be undone.
          </p>
        </div>
        <DeleteAccountForm email={user.email} />
      </section>
    </div>
  );
}
