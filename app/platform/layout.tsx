import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { logoutUser } from "@/app/authorization/actions";
import AppShell from "./AppShell";

// Shell for every /platform page. Pages still call getCurrentUser() and scope
// their own queries: a layout is not a security boundary.
export default async function PlatformLayout({ children }: LayoutProps<"/platform">) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/authorization");
  }

  return (
    <main className="placeholder-page workspace-layout">
      <div className="placeholder-glow" aria-hidden="true" />
      <AppShell
        userName={user.name}
        userEmail={user.email}
        userPlan={user.plan}
        logoutAction={logoutUser}
      >
        {children}
      </AppShell>
    </main>
  );
}
