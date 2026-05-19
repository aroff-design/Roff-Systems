# Architecture

## Stack

| Layer | Tool | Role |
|---|---|---|
| App hosting | Render | Next.js web service |
| DNS + CDN + security | Cloudflare | Domain routing, edge security |
| Database + Auth + Storage | Supabase | Postgres, login, file uploads |
| Code | GitHub | Monorepo source of truth |
| AI | Anthropic API | Embedded chat panel |

## Multi-tenancy

Every cockpit fact table carries a `builder_id` foreign key. Row-level security policies restrict reads/writes to builder rows the current user is mapped to via `cockpit.user_builders`. Adding a new builder is data, not code.

## Database schema (cockpit.*)

### Tenants
- `builders` — one row per builder partner
- `users` — extends `auth.users` with role
- `user_builders` — who can see which builder, at what `view_level` (exec / vp / operator / viewer)

### Reference
- `communities` + `community_aliases` — source-file name variations map to canonical IDs
- `agents` + `agent_aliases` — same pattern
- `plans` — floor plans per builder

### Ingestion
- `weeks` — reporting period per builder
- `uploads` — every file dropped in, with parse status

### Facts
- `traffic_monthly`, `traffic_daily`
- `leads`, `appointments_monthly`
- `sales`, `contingencies`
- `marketing_metrics`

### Strategic
- `goals` — period + community + metric
- `forecasts` — generated per refresh
- `risk_scores` — cancellation / oversupply / velocity / flight
- `anomalies` — auto-detected WoW movements
- `audit_log` — who did what when

## File ingestion pipeline

1. User uploads files via the app
2. Files saved to Supabase Storage with content-addressed paths
3. `cockpit.uploads` row inserted with `parse_status=pending`
4. Parser dispatcher reads `source_type`, calls the right parser module
5. Parser writes to fact tables, updates `parse_status=success`
6. Derived calculations run: forecasts, risk scores, anomalies, conversion grids
7. Dashboard auto-refreshes via Supabase realtime subscription

## Source file types

| Source type key | Target tables |
|---|---|
| `traffic_monthly` | `traffic_monthly`, `traffic_daily` |
| `osc_report` | `leads`, `appointments_monthly` |
| `sales_log` | `sales`, `contingencies`, `plans` |
| `marketing_scorecard` | `marketing_metrics` |
| `sds_report` | various snapshots |
| `area_cma` | reference notes |
| `feature_cma` | reference notes |

## Views

### L1 Exec One-Pager
Auto-generated PDF. KPI tiles. Forecast chart. Wins / risks / actions.

### L2 Operator Cockpit
Live web view. Funnel + Community Health + Agent Health + Pipeline + Action Register. Red / amber / green.

### L3 VP Strategic
Scenario planner, risk scoring, cohort tracking, anomaly feed, attach-rate tracker, auto-memo export.
