import type { UserPlan } from "@/app/generated/prisma/client";

export type PlanLimits = {
  /** Most projects a user may own at once; null means unlimited. */
  maxProjects: number | null;
  /** Scales the base chat budget in `lib/rate-limit.ts`. */
  chatMultiplier: number;
};

// Keep in sync with the Personal tiers on app/pricing/PricingPlans.tsx.
export const PLAN_LIMITS: Record<UserPlan, PlanLimits> = {
  Basic: { maxProjects: 2, chatMultiplier: 1 },
  Pro: { maxProjects: 10, chatMultiplier: 5 },
  Ultra: { maxProjects: null, chatMultiplier: 20 },
};
