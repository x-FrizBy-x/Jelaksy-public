import type { Metadata } from "next";
import Link from "next/link";
import SecondaryPage from "../secondary-page";

export const metadata: Metadata = {
  title: "Terms | Jelaksy",
  description: "The rules for using Jelaksy, in plain language.",
};

const CONTACT_EMAIL = "gordieievoleksandr17@gmail.com";

// Plain-language terms that match what the app does today (no payments, no
// governing-law clause). Review them before charging for plans.
const sections: { id: string; title: string; body: React.ReactNode }[] = [
  {
    id: "who",
    title: "Who we are",
    body: (
      <p>
        Jelaksy is run by Oleksandr Gordieiev, an individual developer. By creating an account or
        using Jelaksy, you agree to these terms. If you don&apos;t agree, please don&apos;t use
        the service.
      </p>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <>
        <p>
          You need to be at least 16 years old to use Jelaksy. Use your own name and an email
          address you control, and keep your password and your Google or GitHub sign-in safe.
          You&apos;re responsible for what happens in your account.
        </p>
        <p>
          If you think someone else has access to it, reset your password and sign out other
          devices in <Link href="/platform/settings">Settings</Link>, then let us know.
        </p>
      </>
    ),
  },
  {
    id: "content",
    title: "Your projects",
    body: (
      <p>
        What you write in Jelaksy, such as project names, descriptions, chat messages and
        roadmaps, stays yours. You allow us to store and process it only to run the service for
        you, which includes sending it to our AI model provider to produce replies, as described
        in the <Link href="/privacy">privacy notice</Link>. Don&apos;t put anything in a project
        that you don&apos;t have the right to share.
      </p>
    ),
  },
  {
    id: "ai",
    title: "AI-generated roadmaps",
    body: (
      <p>
        Replies and roadmaps are written by an AI model. They can be incomplete or wrong, and
        they aren&apos;t professional advice of any kind, whether legal, financial, medical or
        otherwise. Check anything important yourself before you rely on it; the decisions you make
        with a roadmap are yours.
      </p>
    ),
  },
  {
    id: "use",
    title: "Fair use",
    body: (
      <>
        <p>Please don&apos;t use Jelaksy to:</p>
        <ul>
          <li>break the law or infringe someone else&apos;s rights;</li>
          <li>create harmful, abusive or illegal content, or try to make the assistant do so;</li>
          <li>
            get around usage limits, create accounts in bulk, or use automated tools to access
            the service;
          </li>
          <li>
            probe, attack or disrupt the service, or access accounts and data that aren&apos;t
            yours.
          </li>
        </ul>
        <p>
          Each plan has limits on projects and on how much of the assistant you can use; when you
          reach one, you&apos;ll need to wait or delete something before going on.
        </p>
      </>
    ),
  },
  {
    id: "plans",
    title: "Plans and pricing",
    body: (
      <p>
        The Basic plan is free. Pro and Ultra aren&apos;t on sale yet. If we start charging, we
        will publish payment and refund terms first, and you&apos;ll choose whether to upgrade;
        nobody is moved to a paid plan without agreeing to it. We may change what each plan
        includes, and we&apos;ll update the <Link href="/pricing">pricing page</Link> when we do.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Closing an account",
    body: (
      <>
        <p>
          You can delete your account at any time in{" "}
          <Link href="/platform/settings">Settings</Link>; this removes your projects and chats
          right away.
        </p>
        <p>
          We may suspend or close an account that breaks these terms or puts the service or other
          people at risk. We may also change Jelaksy or stop running it. Where we reasonably can,
          we&apos;ll tell you in advance so you have time to copy what you need.
        </p>
      </>
    ),
  },
  {
    id: "liability",
    title: "No guarantees",
    body: (
      <>
        <p>
          Jelaksy is a small project provided as it is, without promises that it will always be
          available, error-free or suited to a particular purpose. Keep your own copy of anything
          you can&apos;t afford to lose.
        </p>
        <p>
          As far as the law allows, we aren&apos;t liable for indirect losses, such as lost
          profits or lost data, that come from using Jelaksy. Nothing in these terms limits
          rights you have under consumer protection law that can&apos;t be waived.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        If we change these terms, we&apos;ll update the date at the top of this page. For changes
        that matter, we&apos;ll also tell you by email or in the app before they take effect. If
        you keep using Jelaksy after that, the new terms apply; if you don&apos;t agree, you can
        delete your account.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Questions",
    body: (
      <p>
        Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or use the{" "}
        <Link href="/contact">contact page</Link>.
      </p>
    ),
  },
];

export default function Terms() {
  return (
    <SecondaryPage
      title="Terms"
      eyebrow="Last updated December 22, 2026"
      description="The rules for using Jelaksy. Written in plain language."
    >
      <div className="privacy-notice">
        {sections.map((section) => (
          <section key={section.id} aria-labelledby={`terms-${section.id}`}>
            <h2 id={`terms-${section.id}`}>{section.title}</h2>
            {section.body}
          </section>
        ))}
      </div>
    </SecondaryPage>
  );
}
