import type { Metadata } from "next";
import Link from "next/link";
import SecondaryPage from "../secondary-page";

export const metadata: Metadata = {
  title: "Privacy | Jelaksy",
  description: "What Jelaksy stores about you, why, and how to remove it.",
};

// A plain-language default notice that describes what the app actually does.
// Review it before launching to real users.
const sections: { id: string; title: string; body: React.ReactNode }[] = [
  {
    id: "collect",
    title: "What we store",
    body: (
      <>
        <p>
          Your name and email address, and a hashed version of your password if you set one.
          If you sign in with Google or GitHub, we store the account ID and email address the
          provider shares with us, never your password there.
        </p>
        <p>
          The projects you create: their names, descriptions, roadmaps, task progress and the
          chat with the planning assistant. We also keep a count of how much of the assistant
          you used recently, so we can apply the limits of your plan.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <p>
        Only to run Jelaksy for you: to sign you in, to save your projects, to generate and update
        your roadmaps, and to send account emails such as verification links and password resets.
        We don&apos;t sell your data, show ads, or use your projects to build profiles about you.
      </p>
    ),
  },
  {
    id: "services",
    title: "Services that help us",
    body: (
      <p>
        Messages you send to the planning assistant, together with your project&apos;s name,
        description and roadmap, are sent to an AI model provider to produce a reply. Account
        emails are delivered by an email service, and your data is kept in a hosted database.
        These services handle it on our behalf and only for those purposes.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <p>
        We use one cookie to keep you signed in, which expires after three days, and short-lived
        cookies that protect the Google and GitHub sign-in flow. There are no advertising or
        tracking cookies.
      </p>
    ),
  },
  {
    id: "control",
    title: "Your control",
    body: (
      <p>
        You can change your name, sign out other devices and delete your account in{" "}
        <Link href="/platform/settings">Settings</Link>. Deleting your account removes your
        profile, projects, chats and sign-in connections right away. Deleting a single project
        removes everything stored with it.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Questions",
    body: (
      <p>
        If you have a question about your data or want it removed, email{" "}
        <a href="mailto:gordieievoleksandr17@gmail.com">gordieievoleksandr17@gmail.com</a> or
        use the <Link href="/contact">contact page</Link>. If this notice changes, we&apos;ll
        update the date at the top of this page.
      </p>
    ),
  },
];

export default function Privacy() {
  return (
    <SecondaryPage
      title="Privacy"
      eyebrow="Last updated December 22, 2026"
      description="What Jelaksy stores about you, why, and how to remove it. Written in plain language."
    >
      <div className="privacy-notice">
        {sections.map((section) => (
          <section key={section.id} aria-labelledby={`privacy-${section.id}`}>
            <h2 id={`privacy-${section.id}`}>{section.title}</h2>
            {section.body}
          </section>
        ))}
      </div>
    </SecondaryPage>
  );
}
