# Roff Systems

Operational intelligence platform for homebuilder leadership.

## Products

Each builder partner has its own cockpit app. Cockpits share a common engine (`packages/core`) and are configured via the database.

| Product | Status |
|---|---|
| Creative Cockpit | In active build |
| Additional builder cockpits | Planned |

## Audience tiers

Each cockpit serves three audiences via permission-scoped views:

| Tier | Audience | View |
|---|---|---|
| L1 | Owner / Executive | One-page PDF, headline KPIs, exception flags |
| L2 | Director / Sales Manager | Operator cockpit — community + agent health, pipeline, action register |
| L3 | VP / Division President | Strategic view — forecasts, risk scoring, scenario planner, auto-memo export |

## Repository layout

```
Roff-Systems/
├── apps/
│   └── creative-cockpit/      Next.js app
├── packages/
│   ├── core/                  Shared engine: schema, parsers, AI tools
│   ├── ui/                    Shared dashboard components
│   └── types/                 Shared TypeScript types
└── docs/                      Architecture + decision records
```

## Stack

- **Frontend:** Next.js 14 (App Router) + TypeScript + Tailwind + shadcn/ui + Tremor
- **Backend:** Supabase (Postgres + Auth + Storage)
- **AI:** Anthropic API
- **Hosting:** Render (web service) behind Cloudflare (DNS + CDN)

## Database

Multi-tenant. One Postgres schema (`cockpit`) hosts every builder cockpit. Row-level security enforces tenant isolation on `builder_id`. Adding a new builder is a config change, not a code change.

## License

Proprietary. See LICENSE.
