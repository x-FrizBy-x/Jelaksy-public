"use client";

import { useState } from "react";
import styles from "./ProjectsDashboard.module.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type PlanName } from "@/components/PlanIcon";
import type { RoadmapSummary } from "@/lib/project-planning";

type Project = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  /** Null until the project has a roadmap (also for just-created projects). */
  progress?: RoadmapSummary | null;
};

// Fixed locale: the server and the browser must format dates identically,
// or hydration mismatches.
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });

function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div className={styles.progressTrack} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const progress = project.progress ?? null;
  const status = !progress || progress.total === 0
    ? { label: "No roadmap yet", className: styles.statusIdle }
    : progress.nextTask === null
      ? { label: "Done", className: styles.statusDone }
      : { label: "In progress", className: styles.statusActive };

  return (
    <article className={styles.projectCard}>
      <Link href={`/platform/projects/${project.id}`} className={styles.projectCardLink}>
        <div className={styles.cardTop}>
          <span className={styles.projectGlyph} aria-hidden="true" />
          <span className={`${styles.statusPill} ${status.className}`}>{status.label}</span>
        </div>
        <h3>{project.name}</h3>
        <p className={styles.projectDescription}>
          {project.description || "A new idea, ready to take shape."}
        </p>
        {progress && progress.total > 0 ? (
          <div className={styles.cardProgress}>
            <div className={styles.cardProgressLabel}>
              <span>{progress.done} of {progress.total} tasks</span>
              <strong>{progress.percent}%</strong>
            </div>
            <ProgressBar percent={progress.percent} label={`${project.name} progress`} />
          </div>
        ) : (
          <p className={styles.cardHint}>Open it to plan a roadmap with the assistant.</p>
        )}
        <div className={styles.cardFooter}>
          <span className={styles.cardPhase}>
            {progress?.currentPhase ?? (progress?.nextTask === null && progress.total > 0 ? "All phases complete" : "Not started")}
          </span>
          <span>{formatDate(project.createdAt)}</span>
        </div>
      </Link>
    </article>
  );
}

export type View = "overview" | "projects";

export default function ProjectsDashboard({
  view,
  userName,
  userPlan,
  maxProjects,
  continueProjectId,
  initialProjects,
}: {
  /** Which dashboard view to show; comes from the ?view= URL parameter. */
  view: View;
  userName: string;
  userPlan: PlanName;
  /** Project cap for the user's plan; null means unlimited. */
  maxProjects: number | null;
  /** Project for the "continue" card: most recently updated with an open task. */
  continueProjectId: string | null;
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

  const atProjectCap =
    maxProjects !== null && projects.length >= maxProjects;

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

  const openCreate = () => {
    setFormError("");
    setCreating(true);
  };
  const continueProject = projects.find((p) => p.id === continueProjectId) ?? sortedProjects[0];
  const totals = projects.reduce(
    (sum, p) => ({ done: sum.done + (p.progress?.done ?? 0), total: sum.total + (p.progress?.total ?? 0) }),
    { done: 0, total: 0 }
  );
  const overallPercent = totals.total === 0 ? null : Math.round((totals.done / totals.total) * 100);
  const newProjectButton = atProjectCap ? (
    <Link className={styles.createButton} href="/pricing">
      <span aria-hidden="true">↑</span>
      <span>Upgrade plan</span>
    </Link>
  ) : (
    <button className={styles.createButton} onClick={openCreate}>
      <span>+</span>
      <span>New project</span>
    </button>
  );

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
                    onClick={openCreate}
                  >
                    <span>+</span>
                    <span>New project</span>
                  </button>
                </section>
              ) : (
                <>
                  <div className={styles.stats}>
                    <div className={styles.stat}>
                      <span>Projects</span>
                      <strong>{projects.length}</strong>
                      <small>{maxProjects === null ? "Unlimited on your plan" : `of ${maxProjects} on ${userPlan}`}</small>
                    </div>
                    <div className={styles.stat}>
                      <span>Tasks done</span>
                      <strong>{totals.done}</strong>
                      <small>{totals.total === 0 ? "No roadmap tasks yet" : `of ${totals.total} across roadmaps`}</small>
                    </div>
                    <div className={styles.stat}>
                      <span>Overall progress</span>
                      <strong>{overallPercent === null ? "–" : `${overallPercent}%`}</strong>
                      {overallPercent !== null ? (
                        <ProgressBar percent={overallPercent} label="Overall progress" />
                      ) : (
                        <small>Starts with your first roadmap</small>
                      )}
                    </div>
                  </div>

                  {continueProject && (
                    <section className={styles.latestTask}>
                      <p className={styles.eyebrow}>CONTINUE WHERE YOU LEFT OFF</p>
                      <h2>{continueProject.name}</h2>
                      {continueProject.progress?.nextTask ? (
                        <>
                          <div className={styles.nextTask}>
                            <span>Next task{continueProject.progress.currentPhase ? ` · ${continueProject.progress.currentPhase}` : ""}</span>
                            <p>{continueProject.progress.nextTask}</p>
                          </div>
                          <div className={styles.cardProgressLabel}>
                            <span>{continueProject.progress.done} of {continueProject.progress.total} tasks</span>
                            <strong>{continueProject.progress.percent}%</strong>
                          </div>
                          <ProgressBar percent={continueProject.progress.percent} label={`${continueProject.name} progress`} />
                        </>
                      ) : (
                        <p className={styles.taskDescription}>
                          {continueProject.progress && continueProject.progress.total > 0
                            ? "Every task is done. Open the project to plan what comes next."
                            : "No roadmap yet. Open the project and the assistant will help you draft one."}
                        </p>
                      )}
                      <Link className={styles.taskLink} href={`/platform/projects/${continueProject.id}`}>
                        {continueProject.progress?.nextTask ? "Continue" : "Open project"}
                        <span aria-hidden="true">→</span>
                      </Link>
                    </section>
                  )}

                  <section className={styles.recent}>
                    <div className={styles.sectionHeading}>
                      <div>
                        <h2>Recent projects</h2>
                      </div>
                      <div className={styles.headingActions}>
                        {projects.length > 3 && (
                          <Link className={styles.viewAll} href="/platform?view=projects">View all</Link>
                        )}
                        {newProjectButton}
                      </div>
                    </div>
                    <div className={styles.projectGrid}>
                      {sortedProjects.slice(0, 3).map((project) => (
                        <ProjectCard project={project} key={project.id} />
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>
          ) : (
            <>
          <div className={styles.welcome}>
            <h1 className={styles.heading}>
              All projects.
            </h1>
          </div>

          <section className={styles.projectsSection}>
            <div className={styles.sectionHeading}>
              <div>
                <h2>All projects</h2>
                {maxProjects !== null && (
                  <p>
                    {projects.length} of {maxProjects} projects on your{" "}
                    {userPlan} plan
                    {atProjectCap && ". Delete a project or upgrade to create more."}
                  </p>
                )}
              </div>

              {newProjectButton}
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
            ) : sortedProjects.length === 0 ? (
              <div className={styles.emptyState}>
                <div className={styles.emptySymbol} aria-hidden="true" />
                <h3>A fresh start.</h3>
                <p>Your ideas deserve a place to grow. Create your first project and get started.</p>
                <button className={styles.createButton} onClick={openCreate}>
                  <span>+</span> Create a project
                </button>
              </div>
            ) : (
              <div className={styles.projectGrid}>
                {sortedProjects.map((project) => (
                  <ProjectCard project={project} key={project.id} />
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
