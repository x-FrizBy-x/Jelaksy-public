"use client";

import Link from "next/link";
import {useState} from "react";
import {ArrowIcon} from "@/components/objects";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import type { UserPlan } from "@/app/generated/prisma/client";

	type Plan = {
		name: string;
		price: string;
		description: string;
		features: string[];
		featured?: boolean;
	};

	const plans: Record<"Personal" | "Business", Plan[]> = {
		Personal: [
			{
				name: "Basic",
				price: "$0",
				description: "Free forever. A focused starting point for your next idea.",
				features: ["Up to 2 projects", "AI-generated phased roadmaps", "Standard AI chat allowance"],
			},
			{
				name: "Pro",
				price: "$20",
				description: "More room to turn ambitious ideas into reality.",
				features: ["Up to 10 projects", "AI-generated phased roadmaps", "5x the AI chat allowance"],
				featured: true,
			},
			{
				name: "Ultra",
				price: "$50",
				description: "The complete toolkit for building without limits.",
				features: ["Unlimited projects", "AI-generated phased roadmaps", "20x the AI chat allowance"],
			},
		],
		Business: [
			{
				name: "Small",
				price: "$79",
				description: "A practical workspace for a growing team.",
				features: ["Up to 5 team members", "Shared project spaces", "Team planning tools"],
			},
			{
				name: "Medium",
				price: "$149",
				description: "A connected command center for active teams.",
				features: ["Up to 20 team members", "Advanced collaboration", "Workspace permissions"],
				featured: true,
			},
			{
				name: "Large",
				price: "$299",
				description: "Flexible structure for organizations at scale.",
				features: ["Unlimited team members", "Multiple workspaces", "Dedicated support"],
			},
		],
	};

	type PlanType = keyof typeof plans;

	// There is no checkout yet: only the database changes `User.plan`. Signed-out
	// visitors go to sign-in; signed-in users see their own plan marked, a way back
	// to the dashboard on Basic, and "Coming soon" on paid plans they can't buy yet.
	function PlanAction({ plan, planType, currentPlan }: { plan: Plan; planType: PlanType; currentPlan: UserPlan | undefined }) {
		const className = `button ${plan.featured ? "button-primary" : "button-outline"}`;

		if (currentPlan === undefined) {
			return (
				<Link className={className} href="/authorization">
					{plan.price === "$0" ? "Start free" : plan.featured ? "Try out" : "Purchase"} <ArrowIcon />
				</Link>
			);
		}
		if (planType === "Business") {
			return <Link className={className} href="/contact">Contact us <ArrowIcon /></Link>;
		}
		if (plan.name === currentPlan) {
			return <button className={className} disabled type="button">Current plan</button>;
		}
		if (plan.name === "Basic") {
			return <Link className={className} href="/platform">Go to dashboard <ArrowIcon /></Link>;
		}
		return <button className={className} disabled type="button">Coming soon</button>;
	}

	/** `currentPlan` is undefined for signed-out visitors. */
	export default function PricingPlans({ currentPlan }: { currentPlan?: UserPlan }) {
		const [planType, setPlanType] = useState<PlanType>("Personal");

		return (
			<main className="pricing-page">
				<div className="pricing-field" aria-hidden="true" />
				<SiteHeader className="pricing-header" />

				<section className="pricing-content" aria-labelledby="pricing-title">
					<span className="eyebrow"><i /> Plans for your next chapter</span>
					<h1 id="pricing-title">Choose your way</h1>
					<p className="pricing-intro">Start with the space you need today. Change plans as your ideas grow</p>

					<div className="plan-tabs" role="tablist" aria-label="Plan type">
						{(["Personal", "Business"] as const).map((type) => (
							<button
								className={`plan-tab ${planType === type ? "plan-tab-active" : ""}`}
								key={type}
								onClick={() => setPlanType(type)}
								role="tab"
								aria-selected={planType === type}
								type="button"
							>
								{type}
							</button>
						))}
					</div>

					<div className="plan-grid">
						{plans[planType].map((plan) => (
							<article className={`plan-card ${plan.featured ? "plan-card-featured" : ""}`} key={plan.name}>
								{plan.featured && <span className="plan-badge">Most popular</span>}
								<h2>{plan.name}</h2>
								<p className="plan-description">{plan.description}</p>
								<div className="plan-price"><strong>{plan.price}</strong><span>/ month</span></div>
								<ul>
									{plan.features.map((feature) => <li key={feature}>{feature}</li>)}
								</ul>
								<PlanAction plan={plan} planType={planType} currentPlan={currentPlan} />
							</article>
						))}
					</div>
				</section>
				<SiteFooter />
			</main>
		);
}
