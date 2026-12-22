import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getOwnedProject, projectNotFound, requireUser } from "@/lib/api";
import { ProjectRoadmapSchema } from "@/lib/project-planning";
import { applyRoadmapEdit, RoadmapEditSchema } from "@/lib/roadmap-editing";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const MAX_WRITE_ATTEMPTS = 3;

/** Applies one hand edit (see RoadmapEditSchema) to the project's roadmap. */
export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { id } = await params;

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
    }

    const parsedEdit = RoadmapEditSchema.safeParse(body);
    if (!parsedEdit.success) {
      return NextResponse.json(
        { error: parsedEdit.error.issues[0]?.message ?? "Roadmap edit is invalid" },
        { status: 400 }
      );
    }

    // Optimistic concurrency, as in the tasks route: the write lands only if
    // the project is unchanged since it was read; otherwise re-read and re-apply.
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
      const project = await getOwnedProject(id, user.id);
      if (!project) return projectNotFound();

      let saved = null;
      if (project.roadmap !== null) {
        const parsedRoadmap = ProjectRoadmapSchema.safeParse(project.roadmap);
        if (!parsedRoadmap.success) {
          return NextResponse.json({ error: "Project roadmap could not be read" }, { status: 409 });
        }
        saved = parsedRoadmap.data;
      }

      const result = applyRoadmapEdit(saved, parsedEdit.data, project.name);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.message },
          { status: result.reason === "not-found" ? 404 : 409 }
        );
      }

      const updated = await prisma.project.updateMany({
        where: { id, ownerId: user.id, version: project.version },
        data: { roadmap: result.roadmap, version: { increment: 1 } },
      });

      if (updated.count === 1) {
        return NextResponse.json({ roadmap: result.roadmap });
      }
    }

    return NextResponse.json(
      { error: "The roadmap was changed by another request. Please try again." },
      { status: 409 }
    );
  } catch (error) {
    console.error("Failed to edit roadmap:", error);
    return NextResponse.json({ error: "Failed to edit roadmap" }, { status: 500 });
  }
}
