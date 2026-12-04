import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import ProjectsDashboard, { type View } from "./ProjectsDashboard";
import { ProjectRoadmapSchema, summarizeRoadmap } from "@/lib/project-planning";
import { PLAN_LIMITS } from "@/lib/plans";


// Unknown views (including the removed ?view=deadlines) fall back to overview.
const VIEWS: View[] = ["overview", "projects"];

export default async function Platform({ searchParams }: PageProps<"/platform">) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/authorization");
  }

  const requested = (await searchParams).view;
  const view = VIEWS.find((v) => v === requested) ?? "overview";

  const projects = await prisma.project.findMany({
    where: { ownerId: user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      description: true,
      createdAt: true,
      updatedAt: true,
      roadmap: true,
    },
  });
  const withProgress = projects.map((project) => {
    const roadmap = ProjectRoadmapSchema.safeParse(project.roadmap);
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt,
      progress: roadmap.success ? summarizeRoadmap(roadmap.data) : null,
    };
  });

  // "Continue" card: the most recently touched project that still has an open
  // task, else the most recently touched one.
  const byRecent = [...withProgress].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const continueProject = byRecent.find((p) => p.progress?.nextTask) ?? byRecent[0] ?? null;

  return (
    <ProjectsDashboard
      view={view}
      userName={user.name}
      userPlan={user.plan}
      maxProjects={PLAN_LIMITS[user.plan].maxProjects}
      continueProjectId={continueProject?.id ?? null}
      initialProjects={withProgress.map((project) => ({
        id: project.id,
        name: project.name,
        description: project.description,
        createdAt: project.createdAt,
        progress: project.progress,
      }))}
    />
  );
}
