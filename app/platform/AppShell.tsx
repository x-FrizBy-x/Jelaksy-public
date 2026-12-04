"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import PlanetMark from "@/components/objects";
import PlanIcon, { type PlanName } from "@/components/PlanIcon";
import styles from "./ProjectsDashboard.module.css";

// Frame shared by every /platform page: top bar, sidebar navigation, account
// menu and the settings dialog. The dashboard's views are URLs
// (/platform?view=projects) so the sidebar works from any page, including
// a project.
export default function AppShell({
  userName,
  userPlan,
  logoutAction,
  children,
}: {
  userName: string;
  userPlan: PlanName;
  logoutAction: () => Promise<void>;
  children: ReactNode;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className={styles.workspace}>
      <header className={styles.topbar}>
        <Link href="/platform" className="brand" aria-label="Jelaksy home">
          <PlanetMark />
          <span>Jelaksy</span>
        </Link>
      </header>

      <div className={styles.layout}>
        <aside className={styles.sidebar}>
          <nav className={styles.sidebarSection} aria-label="Workspace">
            <p className={styles.sidebarLabel}>WORKSPACE</p>
            {/* Reading the URL (useSearchParams) needs a Suspense boundary for prerendering. */}
            <Suspense fallback={<SidebarLinks active={null} />}>
              <ActiveSidebarLinks />
            </Suspense>
          </nav>

          <div className={styles.sidebarBottom}>
            <details className={styles.userMenu}>
              <summary className={styles.userMenuTrigger}>
                <span className={styles.avatar} aria-hidden="true">
                  {(userName.trim()[0] ?? "").toUpperCase()}
                </span>
                <span className={styles.userMenuIdentity}>
                  <strong>{userName || "Your account"}</strong>
                  <small>Account options</small>
                </span>
              </summary>
              <div className={styles.userMenuPanel}>
                <button
                  className={styles.userMenuItem}
                  onClick={() => setSettingsOpen(true)}
                >
                  <span>⚙</span> Settings
                </button>
                <Link className={styles.userMenuItem} href="/pricing">
                  <PlanIcon plan={userPlan} className={styles.planIcon} />
                  Your plan
                  <span
                    className={`${styles.planBadge} ${
                      userPlan === "Basic" ? "" : styles.planBadgePaid
                    }`}
                  >
                    {userPlan}
                  </span>
                </Link>
                <form action={logoutAction} className={styles.logoutForm}>
                  <button className={`${styles.userMenuItem} ${styles.logoutItem}`} type="submit">
                    <span>↪</span> Log out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </aside>

        <div className={styles.main}>{children}</div>
      </div>

      {settingsOpen && (
        <div className={styles.modalBackdrop}>
          <section
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <button
              className={styles.modalClose}
              onClick={() => setSettingsOpen(false)}
              aria-label="Close settings"
            >
              ×
            </button>
            <p className={styles.eyebrow}>YOUR PREFERENCES</p>
            <h2 id="settings-title">Settings.</h2>
            <p className={styles.modalDescription}>
              Workspace settings will live here. We can add profile,
              appearance, and notification options later.
            </p>
            <button
              className={styles.secondaryButton}
              onClick={() => setSettingsOpen(false)}
            >
              Got it
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

type NavKey = "overview" | "projects" | "deadlines";

function ActiveSidebarLinks() {
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  let active: NavKey = "overview";
  if (pathname.startsWith("/platform/projects") || view === "projects") active = "projects";
  else if (view === "deadlines") active = "deadlines";
  return <SidebarLinks active={active} />;
}

const navLinks: { key: NavKey; label: string; href: string; icon: ReactNode }[] = [
  {
    key: "overview",
    label: "Overview",
    href: "/platform",
    icon: <path d="m3.5 10 8.5-7 8.5 7v10.5h-6v-7h-5v7h-6V10Z" />,
  },
  {
    key: "projects",
    label: "Projects",
    href: "/platform?view=projects",
    icon: <path d="M4 4.5h16v15H4zM8 8h8M8 12h8M8 16h5" />,
  },
  {
    key: "deadlines",
    label: "Deadlines",
    href: "/platform?view=deadlines",
    icon: (
      <>
        <path d="M7 3.5v4m10-4v4M4 9h16M5 5.5h14a1 1 0 0 1 1 1v13H4v-13a1 1 0 0 1 1-1Z" />
        <path d="m8.5 14 2 2 5-5" />
      </>
    ),
  },
];

function SidebarLinks({ active }: { active: NavKey | null }) {
  return (
    <>
      {navLinks.map((link) => (
        <Link
          key={link.key}
          href={link.href}
          className={`${styles.navItem} ${active === link.key ? styles.navItemActive : ""}`}
          aria-current={active === link.key ? "page" : undefined}
        >
          <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            {link.icon}
          </svg>
          {link.label}
        </Link>
      ))}
    </>
  );
}
