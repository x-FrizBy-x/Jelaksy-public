import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowIcon } from "@/components/objects";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

export default function SecondaryPage({
  title,
  eyebrow,
  description,
  children,
}: {
  title: string;
  eyebrow: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <main className="placeholder-page">
      <div className="placeholder-glow" aria-hidden="true" />
      <SiteHeader className="secondary-header" />
      <span className="eyebrow"><i /> {eyebrow}</span>
      <h1>{title}</h1>
      <p className="secondary-description">{description}</p>
      {children && <div className="secondary-content">{children}</div>}
      <Link className="button button-primary" href="/">Return home <ArrowIcon /></Link>
      <SiteFooter />
    </main>
  );
}
