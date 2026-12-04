"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { navItems } from "@/components/constants";
import PlanetMark, { ArrowIcon } from "@/components/objects";

// Public-site header shared by the landing, pricing and secondary pages.
// `className` keeps each page's existing header layout (site-header,
// secondary-header, pricing-header); below 760px the links and actions
// collapse into a menu button with a drop-down panel.
export default function SiteHeader({ className }: { className: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close on Escape (returning focus to the toggle) and on clicks outside the header.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const links = navItems.map(([label, href]) => (
    <Link
      href={href}
      key={href}
      aria-current={pathname === href ? "page" : undefined}
      onClick={() => setOpen(false)}
    >
      {label}
    </Link>
  ));

  return (
    <header ref={headerRef} className={`${className} site-header-root${open ? " is-open" : ""}`}>
      <Link className="brand" href="/" aria-label="Jelaksy home">
        <PlanetMark />
        <span>Jelaksy</span>
      </Link>

      <nav className="main-nav header-nav" aria-label="Main navigation">
        {links}
      </nav>

      <div className="header-actions">
        <Link className="login-link" href="/authorization">Log in</Link>
        <Link className="button button-small" href="/authorization?mode=register">
          Get Started <ArrowIcon />
        </Link>
      </div>

      <button
        ref={toggleRef}
        className="nav-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </button>

      <div id={panelId} className="nav-panel" hidden={!open}>
        <nav aria-label="Mobile navigation">{links}</nav>
        <div className="nav-panel-actions">
          <Link className="button button-outline" href="/authorization" onClick={() => setOpen(false)}>
            Log in
          </Link>
          <Link
            className="button button-primary"
            href="/authorization?mode=register"
            onClick={() => setOpen(false)}
          >
            Get Started <ArrowIcon />
          </Link>
        </div>
      </div>
    </header>
  );
}
