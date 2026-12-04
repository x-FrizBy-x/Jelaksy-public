"use client";

import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import PlanetMark from "@/components/objects";
import PlanIcon, { type PlanName } from "@/components/PlanIcon";
import styles from "./ProjectsDashboard.module.css";

// Frame shared by every /platform page: top bar, sidebar navigation and the
// account menu. The dashboard's views are URLs
// (/platform?view=projects) so the sidebar works from any page, including
// a project.
type Account = {
  userName: string;
  userEmail: string;
  userPlan: PlanName;
  logoutAction: () => Promise<void>;
};

export default function AppShell({ children, ...account }: Account & { children: ReactNode }) {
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
            <AccountMenu {...account} />
          </div>
        </aside>

        <div className={styles.main}>{children}</div>
      </div>

    </div>
  );
}

const initial = (name: string) => (name.trim()[0] ?? "").toUpperCase();

// Account pop-up at the bottom of the sidebar. A <details> element keeps it
// working without JS; Escape and outside clicks close it, which <details>
// does not do on its own.
function AccountMenu({ userName, userEmail, userPlan, logoutAction }: Account) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  // The layout persists across navigations, so close the menu ourselves.
  const close = () => menuRef.current?.removeAttribute("open");
  // Settings lives in this menu, so the account button carries the
  // "you are here" highlight on that page.
  const onSettings = usePathname().startsWith("/platform/settings");

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
        menuRef.current?.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <details
      className={styles.userMenu}
      ref={menuRef}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className={`${styles.userMenuTrigger} ${onSettings ? styles.userMenuTriggerActive : ""}`}
        aria-label={`Account menu for ${userName || "your account"}`}
      >
        <span className={styles.avatar} aria-hidden="true">{initial(userName)}</span>
        <span className={styles.userMenuIdentity}>
          <strong>{userName || "Your account"}</strong>
          <small>{userPlan} plan</small>
        </span>
        <svg className={styles.userMenuChevron} viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4.5 10 3.5-3.5 3.5 3.5" />
        </svg>
      </summary>

      <div className={styles.userMenuPanel}>
        <div className={styles.userMenuHeader}>
          <span className={`${styles.avatar} ${styles.avatarLarge}`} aria-hidden="true">
            {initial(userName)}
          </span>
          <span className={styles.userMenuIdentity}>
            <strong>{userName || "Your account"}</strong>
            <small title={userEmail}>{userEmail}</small>
          </span>
        </div>

        <div className={styles.userMenuGroup}>
          <Link className={styles.userMenuItem} href="/platform/settings" onClick={close}>
            <svg className={styles.menuIcon} viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="2.5" />
              <path d="M10 2.5v2m0 11v2M2.5 10h2m11 0h2M4.7 4.7l1.4 1.4m7.8 7.8 1.4 1.4M4.7 15.3l1.4-1.4m7.8-7.8 1.4-1.4" />
            </svg>
            Settings
          </Link>
          <Link className={styles.userMenuItem} href="/platform/settings#plan" onClick={close}>
            <PlanIcon plan={userPlan} className={styles.menuIcon} />
            Your plan
            {userPlan === "Basic" ? (
              <span className={styles.upgradeChip}>Upgrade</span>
            ) : (
              <span className={styles.planBadge}>{userPlan}</span>
            )}
          </Link>
        </div>

        <form action={logoutAction} className={styles.userMenuGroup}>
          <button className={`${styles.userMenuItem} ${styles.logoutItem}`} type="submit">
            <svg className={styles.menuIcon} viewBox="0 0 20 20" aria-hidden="true">
              <path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
              <path d="M12 6.5 15.5 10 12 13.5M15.5 10H8" />
            </svg>
            Log out
          </button>
        </form>
      </div>
    </details>
  );
}

type NavKey = "overview" | "projects" | "deadlines";

function ActiveSidebarLinks() {
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  let active: NavKey = "overview";
  if (pathname.startsWith("/platform/settings")) return <SidebarLinks active={null} />;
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
