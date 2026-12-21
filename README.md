# FounderOS

[![CI](https://github.com/saadmaz/FounderOS/actions/workflows/ci.yml/badge.svg)](https://github.com/saadmaz/FounderOS/actions/workflows/ci.yml)

An operating system for founders running several companies: projects, tasks, time, finances, CRM, goals and documents in one place.

**Live:** [work.saadmaz.com](https://work.saadmaz.com)

## About

A project by [Saad Mazhar](https://www.saadmaz.com).

## Features

- **Companies:** one workspace per company, with its own currency, notes, documents and members.
- **Projects and tasks:** kanban boards, estimates, off-hours tracking and recurring work.
- **Time:** timers and manual entries; meetings count towards hours logged.
- **Finance:** budgets, expenses, investments and CSV export.
- **CRM:** contacts and deals.
- **Goals, ideas and learning:** progress tracking for each.
- **Meetings and calendar:** recurring meetings, `.ics` export and Google Calendar sync.
- **Analytics and dashboard:** calendar reporting periods compared with the period before.

## Routes

- /
- /analytics
- /auth/action
- /calendar
- /companies
- /companies/[companyId]
- /crm
- /dashboard
- /documents
- /finance
- /goals
- /help
- /ideas
- /invite/[inviteId]
- /learning
- /login
- /meetings
- /meetings/[meetingId]
- /profile
- /projects
- /projects/[projectId]
- /settings
- /tasks
- /time

## Tech stack

- Next.js
- React
- TypeScript
- Tailwind CSS
- Framer Motion
- Firebase
- Zustand
- Recharts
- React Hook Form
- Zod
- OpenNext for Cloudflare
- Cloudflare R2 (file storage)

## Getting started

You need Node.js 24.12 or later.

```bash
npm install
npm run dev
```

The app reads its public Firebase settings from `.env`. Server-only secrets for the Cloudflare Worker are listed by name in [`.dev.vars.example`](.dev.vars.example): copy it to `.dev.vars` (gitignored) for `npm run preview`, and set each one with `npx wrangler secret put <NAME>` in production.

| Secret | Used for |
| --- | --- |
| `FIREBASE_ADMIN_*` | Server-side Firebase Admin access |
| `FILE_LINK_SECRET` | Signs short-lived file download links |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO` | Invite and notification emails |
| `GOOGLE_OAUTH_*`, `GOOGLE_CALENDAR_WEBHOOK_TOKEN` | Google Calendar sync |
| `CRON_SECRET` | Authenticates the Worker's scheduled calls to `/api/cron/*` |

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Type-check with `tsc` |
| `npm test` | Run the unit tests once (Vitest) |
| `npm run test:watch` | Run the unit tests in watch mode |
| `npm run test:rules` | Test `firestore.rules` in the emulator (needs Java and the Firebase CLI) |
| `npm run emulators` | `firebase emulators:start` |
| `npm run seed` | `node scripts/seed.mjs` |
| `npm run postinstall` | `patch-package` |
| `npm run preview` | Preview the production build |
| `npm run deploy` | Deploy |
| `npm run cf-typegen` | Generate Cloudflare binding types |

## Testing

Unit tests live in `__tests__/` folders next to the code. They cover the pure business logic (recurring series, reporting periods, time and billing totals, `.ics` export, formatting) and the file storage API, including who may open or delete each file. They run in a fixed time zone (`Asia/Colombo`, set in `vitest.config.ts`) so date maths gives the same result everywhere.

`tests/rules/` tests `firestore.rules`: workspace isolation, co-founder company scoping and role limits. The browser talks to Firestore directly, so those rules are what enforces access.

CI runs lint, typecheck, both test suites and the Worker build on every push to `main` and every pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## Project structure

```text
src/
  app/          Next.js App Router pages and API routes
  components/   UI components (shadcn/ui based)
  lib/
    data/       Firestore reads and writes, one file per collection
    auth/       Firebase Authentication helpers
    files/      File storage (Cloudflare R2): keys, access rules, signed links
    finance/    Budget and currency logic
    __tests__/  Unit tests
scripts/        Demo data for the emulators
worker.ts       Cloudflare Worker entry (scheduled jobs)
firestore.rules, storage.rules   Security rules
```

## How finance is calculated

- **Available funds** = invested − spent from company funds − reimbursements paid out.
- **Owed to a person** = what they paid personally and haven't been reimbursed for.
- **Total spent** = every expense, however it was paid.
- **Budget used** = expenses in the same company, category and currency, dated within the budget's period.
- Currencies are never converted or added together. Totals list each one, and charts show the main one.

The logic is in `src/lib/finance/`.

## File storage

Documents, receipts, logos and avatars live in the private R2 bucket `founderos-files`, bound to the Worker as `FILES`, so there are no storage keys to manage. `npm run dev` uses a local simulation of it.

- Uploads and deletes go through `/api/files`, which checks the caller's workspace role.
- Documents and receipts are private. A file is readable by exactly the people who can read the record it's attached to, and opens through a signed link that lasts 5 minutes.
- Logos and avatars are public, at unguessable URLs.

## Deployment

Deployed to Cloudflare Workers (`wrangler.jsonc`). A new environment needs the bucket (`npx wrangler r2 bucket create founderos-files`) and the secrets above.

Merging to `main` deploys the Worker only. Changes to `firestore.rules`, `storage.rules` or the indexes need `firebase deploy --only firestore,storage`.

## Licence

No licence is granted. All rights reserved by Saad Mazhar.
