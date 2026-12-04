import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import ProjectsDashboard, { type View } from "./ProjectsDashboard";
import { ProjectRoadmapSchema } from "@/lib/project-planning";
import { PLAN_LIMITS } from "@/lib/plans";


const VIEWS: View[] = ["overview", "projects", "deadlines"];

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
      roadmap: true,
    },
  });
  const latestProject = projects[0];
  const latestRoadmap = latestProject
    ? ProjectRoadmapSchema.safeParse(latestProject.roadmap)
    : null;
  const latestTask = latestProject
    ? {
        projectId: latestProject.id,
        projectName: latestProject.name,
        task: latestRoadmap?.success
          ? latestRoadmap.data.phases.flatMap((phase) => phase.tasks)[0] ?? null
          : null,
      }
    : null;

  return (
    <ProjectsDashboard
      view={view}
      userName={user.name}
      userPlan={user.plan}
      maxProjects={PLAN_LIMITS[user.plan].maxProjects}
      latestTask={latestTask}
      initialProjects={projects.map((project) => ({
        id: project.id,
        name: project.name,
        description: project.description,
        createdAt: project.createdAt.toISOString(),
      }))}
    />
  );
}
