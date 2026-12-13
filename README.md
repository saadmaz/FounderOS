# FounderOS

An operating system for founders running several companies: projects, tasks, time, finances, CRM, goals and documents in one place.

**Live:** [work.saadmaz.com](https://work.saadmaz.com)

## About

A project by [Saad Mazhar](https://www.saadmaz.com).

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

## Getting started

You need Node.js 20 or later.

```bash
npm install
npm run dev
```

The app reads its backend settings from environment variables in `.env`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm run emulators` | `firebase emulators:start` |
| `npm run seed` | `node scripts/seed.mjs` |
| `npm run postinstall` | `patch-package` |
| `npm run preview` | Preview the production build |
| `npm run deploy` | Deploy |
| `npm run cf-typegen` | Generate Cloudflare binding types |

## Deployment

Deployed to Cloudflare Workers (`wrangler.jsonc`).

## Licence

No licence is granted. All rights reserved by Saad Mazhar.
