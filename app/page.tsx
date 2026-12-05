import Link from "next/link";
import {navItems} from "@/components/constants";
import SiteHeader from "@/components/SiteHeader";
import PlanetMark, {ArrowIcon} from "@/components/objects";



// Footer brand: scrolls back to the top of the landing page.
function Brand() {
	return (
		<a className="brand" href="#top" aria-label="Back to top">
			<PlanetMark />
			<span>Jelaksy</span>
		</a>
	);
}

// Static, decorative picture of the product: a chat on the left, the
// roadmap it produced on the right. Mirrors the real project page.
function ProductPreview() {
	return (
		<div className="lp-window" role="img" aria-label="Preview of a Jelaksy project: a planning chat next to a phased roadmap at 40% progress">
			<div className="lp-window-bar" aria-hidden="true">
				<span className="lp-dots"><i /><i /><i /></span>
				<span className="lp-address">jelaksy.app / projects / indie-game</span>
				<span />
			</div>
			<div className="lp-window-body" aria-hidden="true">
				<div className="lp-chat">
					<p className="lp-label">Planning assistant</p>
					<div className="lp-msg lp-msg-user">I want to ship a small roguelike on Steam by summer. Solo, evenings only.</div>
					<div className="lp-msg">
						Great scope for solo work. I split it into <strong>4 phases</strong>, starting with a playable core loop so you can test the fun early.
					</div>
					<div className="lp-msg lp-msg-user">Can we fit a demo for Next Fest?</div>
					<div className="lp-typing"><i /><i /><i /></div>
					<div className="lp-composer">Share an idea, constraint, or next step<span>Send</span></div>
				</div>
				<div className="lp-roadmap">
					<p className="lp-label">Roadmap</p>
					<h3>Indie roguelike</h3>
					<div className="lp-progress"><span>4 of 10 tasks</span><b>40%</b><div><i /></div></div>
					<ol>
						<li className="lp-phase lp-phase-done">
							<span>01</span><div><strong>Core loop</strong><small>3/3</small>
								<ul><li className="done">Movement and combat</li><li className="done">One enemy type</li><li className="done">Run reset</li></ul>
							</div>
						</li>
						<li className="lp-phase lp-phase-active">
							<span>02</span><div><strong>Demo build</strong><small>1/3</small>
								<ul><li className="done">Three handmade rooms</li><li>Steam page draft</li><li>Next Fest sign-up</li></ul>
							</div>
						</li>
						<li className="lp-phase"><span>03</span><div><strong>Content</strong><small>0/2</small></div></li>
						<li className="lp-phase"><span>04</span><div><strong>Launch</strong><small>0/2</small></div></li>
					</ol>
				</div>
			</div>
		</div>
	);
}

const steps = [
	{ n: "01", title: "Describe your idea", text: "Name the project and say what you want to build, in a sentence or a page." },
	{ n: "02", title: "Shape it in a chat", text: "The assistant drafts a phased roadmap, then reworks it as you add constraints, deadlines and questions." },
	{ n: "03", title: "Work through it", text: "Check tasks off in order. Phases complete themselves, and progress shows how far you have come." },
];

// 20px line icons for the feature cards (stroke uses currentColor).
const featureIcons = {
	phases: <svg viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="4" rx="1.5" /><rect x="3" y="9.5" width="10" height="4" rx="1.5" /><rect x="3" y="16" width="6" height="1.5" rx=".75" /></svg>,
	listen: <svg viewBox="0 0 20 20"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v4a2.5 2.5 0 0 1-2.5 2.5H9l-3.5 3v-3h0A1.5 1.5 0 0 1 4 11.5z" /><path d="M7.5 8.5h5" /></svg>,
	progress: <svg viewBox="0 0 20 20"><path d="M3 15.5 8 10l3 3 6-7" /><path d="M13 6h4v4" /></svg>,
	privacy: <svg viewBox="0 0 20 20"><rect x="4.5" y="9" width="11" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>,
};

const features = [
	{ icon: featureIcons.phases, title: "Phased roadmaps", text: "Every plan is broken into phases and concrete tasks, not a wall of advice." },
	{ icon: featureIcons.listen, title: "A plan that listens", text: "Change your mind mid-chat. The roadmap updates, and tasks that carry over keep their progress." },
	{ icon: featureIcons.progress, title: "Progress you can see", text: "Tasks unlock in order, so the next step is always clear and the bar keeps moving." },
	{ icon: featureIcons.privacy, title: "Private by default", text: "Projects belong to your account only. Sign in with email, Google or GitHub." },
];

export default function Home() {
	return (
		<main id="top" className="site-shell">
			<div className="space-field" aria-hidden="true"><span className="star-layer one" /><span className="star-layer two" /><span className="nebula nebula-one" /><span className="nebula nebula-two" /></div>
			<SiteHeader className="site-header" />

			<section className="hero lp-hero">
				<div className="hero-orbit orbit-large" aria-hidden="true" /><div className="hero-orbit orbit-small" aria-hidden="true" />
				<div className="hero-copy">
					<span className="eyebrow"><i /> The space to build what&apos;s next</span>
					<h1><span>Explore the future<br />with Jelaksy</span></h1>
					<p>Describe an idea, shape it with an AI planning assistant, and get a phased roadmap you can work through one task at a time.</p>
					<div className="lp-hero-actions">
						<Link className="button button-primary" href="/authorization?mode=register">Get started free <ArrowIcon /></Link>
						<a className="button button-outline" href="#how">See how it works</a>
					</div>
				</div>
			</section>

			<section className="lp-preview" aria-label="Product preview">
				<ProductPreview />
			</section>

			<section className="lp-section" id="how" aria-labelledby="how-title">
				<div className="lp-section-head">
					<span className="eyebrow"><i /> How it works</span>
					<h2 id="how-title">From first thought to <em>finished</em></h2>
				</div>
				<ol className="lp-steps">
					{steps.map((step) => (
						<li className="lp-step" key={step.n}>
							<span className="lp-step-n">{step.n}</span>
							<h3>{step.title}</h3>
							<p>{step.text}</p>
						</li>
					))}
				</ol>
			</section>

			<section className="lp-section" aria-labelledby="features-title">
				<div className="lp-section-head">
					<span className="eyebrow"><i /> Why Jelaksy</span>
					<h2 id="features-title">Planning that keeps <em>moving</em></h2>
				</div>
				<div className="lp-features">
					{features.map((feature) => (
						<article className="lp-feature" key={feature.title}>
							<span className="lp-feature-icon" aria-hidden="true">{feature.icon}</span>
							<h3>{feature.title}</h3>
							<p>{feature.text}</p>
						</article>
					))}
				</div>
			</section>

			<section className="lp-section">
				<div className="lp-pricing">
					<div>
						<span className="eyebrow"><i /> Pricing</span>
						<h2>Start <em>free</em>, upgrade when you grow</h2>
						<p>The Basic plan is free forever with up to 2 projects. Pro and Ultra add more projects and a bigger AI chat allowance.</p>
					</div>
					<div className="lp-pricing-actions">
						<Link className="button button-primary" href="/authorization?mode=register">Start free <ArrowIcon /></Link>
						<Link className="button button-outline" href="/pricing">Compare plans</Link>
					</div>
				</div>
			</section>

			<section className="final-cta" id="contact-us">
				<div className="cta-stars" aria-hidden="true" />
				<div className="cta-copy">
					<span className="eyebrow">
						<i /> Your next chapter starts here
						</span><h2>Ready to <em>explore?</em></h2>
						<Link className="button button-primary" href="/authorization?mode=register">Get Started <ArrowIcon /></Link>
						</div>
			</section>

			<footer className="site-footer" id="footer">
				<Brand /><div className="footer-links">{navItems.map(([label, href]) => <a href={href} key={href}>{label}</a>)}<Link href="/privacy">Privacy</Link></div><span className="copyright">© 2026 Jelaksy</span>
			</footer>
		</main>
	);
}
