import Link from "next/link";
import { navItems } from "@/components/constants";
import PlanetMark from "@/components/objects";

// Site-wide footer: the header's nav plus the legal pages, which are linked
// only from here. On the landing page the brand scrolls back to the top;
// elsewhere it goes home.
export default function SiteFooter({ brandHref = "/" }: { brandHref?: string }) {
	return (
		<footer className="site-footer" id="footer">
			<Link className="brand" href={brandHref} aria-label={brandHref === "/" ? "Jelaksy home" : "Back to top"}>
				<PlanetMark />
				<span>Jelaksy</span>
			</Link>
			<div className="footer-links">
				{navItems.map(([label, href]) => <Link href={href} key={href}>{label}</Link>)}
				<Link href="/privacy">Privacy</Link>
				<Link href="/terms">Terms</Link>
			</div>
			<span className="copyright">© 2026 Jelaksy</span>
		</footer>
	);
}
