"use client";

import { useState } from "react";
import styles from "./ProjectsDashboard.module.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type PlanName } from "@/components/PlanIcon";

type Project = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
};

export type View = "overview" | "projects" | "deadlines";
type LatestTask = {
  projectId: string;
  projectName: string;
  task: string | null;
} | null;

export default function ProjectsDashboard({
  view,
  userName,
  userPlan,
  maxProjects,
  latestTask,
  initialProjects,
}: {
  /** Which dashboard view to show; comes from the ?view= URL parameter. */
  view: View;
  userName: string;
  userPlan: PlanName;
  /** Project cap for the user's plan; null means unlimited. */
  maxProjects: number | null;
  latestTask: LatestTask;
  initialProjects: Project[];
}) {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [formError, setFormError] = useState("");

  async function loadProjects() {
    try {
      setError("");

      const response = await fetch("/api/projects");

      if (!response.ok) {
        throw new Error("Could not load projects");
      }

      const data: Project[] = await response.json();
      setProjects(data);
    } catch (error) {
      console.error(error);
      setError("We couldn't load your projects. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const sortedProjects = [...projects].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
      new Date(a.createdAt).getTime()
  );

  const canCreateProject =
    view === "overview" ||
    view === "projects";

  const atProjectCap =
    maxProjects !== null && projects.length >= maxProjects;

  const displayedProjects = view === "deadlines" ? [] : sortedProjects;

  async function createProject(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setFormError("");

    if (!newName.trim() || !newDescription.trim()) {
      setFormError("Please enter a project name and description.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: newName.trim(),
          description: newDescription.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Could not create the project."
        );
      }

      setProjects((current) => [data, ...current]);
      setNewName("");
      setNewDescription("");
      setCreating(false);
      router.push(`/platform/projects/${data.id}`);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Something went wrong."
      );
    } finally {
      setSaving(false);
    }
  }

  const pageTitle = view === "projects" ? "All projects." : "Your deadlines.";

  return (
    <>
        <div className={styles.content}>
          {view === "overview" ? (
            <div className={styles.overview}>
              <div className={styles.overviewWelcome}>
                <h1 className={styles.heading}>Welcome back, {userName}</h1>
              </div>

              {loading ? (
                <div className={styles.message}>
                  <span className={styles.spinner} />
                  <p>Preparing your workspace...</p>
                </div>
              ) : error ? (
                <div className={styles.message} role="alert">
                  <p>{error}</p>
                  <button
                    className={styles.secondaryButton}
                    onClick={() => {
                      setLoading(true);
                      loadProjects();
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : projects.length === 0 ? (
                <section className={styles.firstProject}>
                  <p className={styles.eyebrow}>A FRESH START</p>
                  <h2>Create your first project with Jelaksy.</h2>
                  <p>Bring your idea. Jelaksy will help turn it into a clear roadmap and actionable tasks.</p>
                  <button
                    className={`${styles.createButton} ${styles.largeCreateButton}`}
                    onClick={() => {
                      setFormError("");
                      setCreating(true);
                    }}
                  >
                    <span>+</span>
                    <span>New project</span>
                  </button>
                </section>
              ) : (
                <section className={styles.latestTask}>
                  <p className={styles.eyebrow}>
                    {latestTask?.task ? "YOUR NEXT TASK" : "LATEST PROJECT"}
                  </p>
                  <h2>{latestTask?.projectName ?? projects[0].name}</h2>
                  <p className={styles.taskDescription}>
                    {latestTask?.task ??
                      "Your roadmap is ready to take shape. Open this project to map out your next steps with Jelaksy."}
                  </p>
                  <Link
                    className={styles.taskLink}
                    href={`/platform/projects/${latestTask?.projectId ?? projects[0].id}`}
                  >
                    {latestTask?.task ? "Get to the task" : "Open latest project"}
                    <span aria-hidden="true">→</span>
                  </Link>
                </section>
              )}
            </div>
          ) : (
            <>
          <div className={styles.welcome}>
            <h1 className={styles.heading}>
              {pageTitle}
            </h1>
          </div>

          <section className={styles.projectsSection}>
            <div className={styles.sectionHeading}>
              <div>
                <h2>
                  {view === "deadlines" ? "Upcoming deadlines" : "All projects"}
                </h2>
                {view === "projects" && maxProjects !== null && (
                  <p>
                    {projects.length} of {maxProjects} projects on your{" "}
                    {userPlan} plan
                    {atProjectCap && ". Delete a project or upgrade to create more."}
                  </p>
                )}
              </div>

              {canCreateProject &&
                (atProjectCap ? (
                  <Link className={styles.createButton} href="/pricing">
                    <span aria-hidden="true">↑</span>
                    <span>Upgrade plan</span>
                  </Link>
                ) : (
                  <button
                    className={styles.createButton}
                    onClick={() => {
                      setFormError("");
                      setCreating(true);
                    }}
                  >
                    <span>+</span>
                    <span>New project</span>
                  </button>
                ))}
            </div>

            {loading ? (
              <div className={styles.message}>
                <span className={styles.spinner} />
                <p>Preparing your workspace...</p>
              </div>
            ) : error ? (
              <div className={styles.message} role="alert">
                <p>{error}</p>
                <button
                  className={styles.secondaryButton}
                  onClick={() => {
                    setLoading(true);
                    loadProjects();
                  }}
                >
                  Try again
                </button>
              </div>
            ) : displayedProjects.length === 0 ? (
              <div className={styles.emptyState}>
                <div className={styles.emptySymbol} aria-hidden="true" />
                <h3>
                  {view === "deadlines"
                    ? "Nothing due just yet."
                    : "A fresh start."}
                </h3>
                <p>
                  {view === "deadlines"
                    ? "Deadlines from your project roadmaps will appear here."
                    : "Your ideas deserve a place to grow. Create your first project and get started."}
                </p>
                {canCreateProject && (
                  <button
                    className={styles.createButton}
                    onClick={() => {
                      setFormError("");
                      setCreating(true);
                    }}
                  >
                    <span>+</span> Create a project
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.projectGrid}>
                {displayedProjects.map((project) => (
                  <article className={styles.projectCard} key={project.id}>
                    <div className={styles.cardTop}>
                      <span className={styles.projectGlyph} aria-hidden="true" />
                    </div>

                    <Link href={`/platform/projects/${project.id}`} className={styles.projectCardLink}>
                      <h3>{project.name}</h3>
                      <p className={styles.projectDescription}>
                        {project.description ||
                          "A new idea, ready to take shape."}
                      </p>

                      <div className={styles.cardFooter}>
                        <span>
                          {new Date(
                            project.createdAt
                          ).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                    </Link>
                  </article>
                ))}

              </div>
            )}
          </section>
            </>
          )}
        </div>

      {creating && (
        <div
          className={styles.modalBackdrop}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setCreating(false);
            }
          }}
        >
          <section
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
          >
            <button
              className={styles.modalClose}
              onClick={() => setCreating(false)}
              disabled={saving}
              aria-label="Close"
            >
              ×
            </button>

            <p className={styles.eyebrow}>NEW BEGINNING</p>
            <h2 id="create-project-title">Create a project.</h2>
            <p className={styles.modalDescription}>
              Give your next idea a name. You can figure out the rest as you go.
            </p>

            <form
              className={styles.createForm}
              onSubmit={createProject}
            >
              <label htmlFor="project-name">Project name</label>
              <input
                id="project-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. My next big idea"
                maxLength={100}
                required
                autoFocus
              />

              <label htmlFor="project-description">
                Description
              </label>
              <textarea
                id="project-description"
                value={newDescription}
                onChange={(event) =>
                  setNewDescription(event.target.value)
                }
                placeholder="What's this project about?"
                rows={3}
                maxLength={1000}
                required
              />

              {formError && (
                <p className={styles.formError} role="alert">
                  {formError}
                </p>
              )}

              <button
                className={styles.createButton}
                type="submit"
                disabled={saving}
              >
                {saving ? "Creating..." : "Create project"}
              </button>
            </form>
          </section>
        </div>
      )}

    </>
  );
}
