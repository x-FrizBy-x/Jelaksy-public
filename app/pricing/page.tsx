import { getCurrentUser } from "@/lib/session";
import PricingPlans from "./PricingPlans";

// Reads the session so the plan buttons can match who is looking.
export default async function PricingPage() {
  const user = await getCurrentUser();
  return <PricingPlans currentPlan={user?.plan} />;
}
