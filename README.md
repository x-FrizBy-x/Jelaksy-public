# Jelaksy

Jelaksy is a project-planning app that turns a project idea into a practical roadmap. Users create projects, chat with an AI planning assistant that drafts a phased roadmap, and check off tasks as they go.

## Features

- Email registration with verification links, password reset, and Google/GitHub sign-in
- Signed session cookies that can be revoked across devices
- Project creation with a required description
- AI-assisted project roadmaps with phases and actionable tasks
- Per-project conversation history and saved task progress
- Per-user AI token budget with rate limiting

## Tech stack

- Next.js 16, React 19, and TypeScript
- PostgreSQL with Prisma ORM 7 and the Neon serverless driver
- LangChain's OpenAI-compatible chat integration
- Zod for request and AI response validation
- Vitest for unit and route tests

## Requirements

- Node.js 20 or later and npm
- A PostgreSQL database reachable by the app (Neon is used by the Prisma adapter)
- An OpenAI API key, or an OpenAI-compatible model server such as Ollama

## Run locally

1. Clone the repository and install its dependencies:

   ```powershell
   git clone https://github.com/x-FrizBy-x/my-ai-app.git
   cd my-ai-app
   npm ci
   ```

2. Create your local environment file from the tracked template:

   ```powershell
   Copy-Item .env.example .env
   ```

   Fill in `DATABASE_URL`, `SESSION_SECRET`, and the AI settings described below. Use `.env` for local development because Prisma CLI loads it via `dotenv/config`; Next.js also reads it. `.env` and `.env.local` are intentionally excluded from Git because they may contain credentials.

3. Set up the database schema. For a **new, empty database**, run:

   ```powershell
   npx prisma db push
   ```

   This project currently has no checked-in Prisma migration files while the schema is still changing. `db push` applies the Prisma schema directly to the configured database. Do not point it at a database containing important data without first inspecting the schema changes and creating a backup.

4. Start the development server:

   ```powershell
   npm run dev
   ```

   Visit [http://localhost:3000](http://localhost:3000).

## Environment variables

Use `.env` for local development. For a deployment, set these values in the hosting provider's server-side environment-variable settings.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `SESSION_SECRET` | Yes | Secret used to sign session tokens; use a long random value |
| `OPENAI_API_KEY` | For AI chat | OpenAI API key, or a non-empty placeholder for an Ollama OpenAI-compatible endpoint |
| `OPENAI_MODEL` | No | Model name; defaults to `gpt-4o-mini` |
| `OPENAI_BASE_URL` | No | OpenAI-compatible API base URL; leave unset for OpenAI |
| `CHAT_ENABLED` | No | Set to `false` to turn off AI chat (e.g. a public demo); roadmaps stay viewable and editable |
| `APP_URL` | In production | Public base URL (default `http://localhost:3000`); used in verification links and OAuth redirect URIs |
| `RESEND_API_KEY`, `EMAIL_FROM` | For real email | Resend key and verified sender. If the key is unset, verification links are printed to the server console |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For Google sign-in | OAuth client; redirect URI `APP_URL/api/auth/oauth/google/callback` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | For GitHub sign-in | OAuth app; callback URL `APP_URL/api/auth/oauth/github/callback` |

Generate a session secret in PowerShell with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### OpenAI

```env
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-4o-mini
```

### Local Ollama

Install Ollama and download a tool-calling-capable model, for example:

```powershell
ollama pull llama3.1
```

Then use:

```env
OPENAI_API_KEY=ollama
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_MODEL=llama3.1
```

The OpenAI-compatible client requires a non-empty API key, but Ollama ignores this placeholder. The Ollama service must be running and reachable from the Next.js server. In a deployed app, `localhost` means the deployment server, not your computer: use a securely hosted, network-accessible inference endpoint instead. Never expose Ollama or your database by opening them to the public internet without appropriate access controls.

Keep all secrets server-side. Do not prefix them with `NEXT_PUBLIC_`, commit real `.env` files, or paste credentials into issue trackers or screenshots.

## Database notes

The Prisma schema is in [`prisma/schema.prisma`](./prisma/schema.prisma). It defines users, projects, sign-in tokens and usage records; each project's roadmap and chat history are stored as JSON in PostgreSQL.

Prisma Client is generated automatically by `npm run dev` and `npm run build`. For a fresh database, create the schema with `npx prisma db push` before using the app. Once the schema settles, switch to proper migrations (`prisma migrate`) rather than relying on an unreviewed schema push.

## Checks and production build

```powershell
npm run lint
npx tsc --noEmit
npm test
npm run build
```

To run the production build locally:

```powershell
npm run start
```

## Deployment

The app runs on any Node.js host, such as Vercel. A deployment needs its own PostgreSQL database and the environment variables above set in the host's settings, never in a committed file.

1. Create a PostgreSQL database for the deployment and set its connection string as `DATABASE_URL` in the host's settings, along with a newly generated `SESSION_SECRET`, `APP_URL`, and the AI, email and OAuth variables you need. A local Ollama URL will not work from a hosted server.
2. Initialize the **empty** deployment database from your machine, setting its URL for that command only:

   ```powershell
   $env:DATABASE_URL = "your-deployment-database-url"
   npx prisma db push
   Remove-Item Env:DATABASE_URL
   ```

3. Import the repository into the host and deploy; the build script generates Prisma Client.

If a secret was ever committed, removing it in a later commit is not enough: rotate it.
