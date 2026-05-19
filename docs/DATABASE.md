# Database

Hosted in a shared Supabase project. Two products coexist via separate schemas:

| Schema | Product | Notes |
|---|---|---|
| `public` | Pre-existing product | Untouched by Cockpit. |
| `cockpit` | Roff Systems product suite | All Cockpit tables here. |

## Cockpit tables (22)

Tenant-scoped via `builder_id` + row-level security.

```
cockpit.builders                cockpit.uploads
cockpit.users                   cockpit.weeks
cockpit.user_builders           cockpit.traffic_monthly
cockpit.communities             cockpit.traffic_daily
cockpit.community_aliases       cockpit.leads
cockpit.agents                  cockpit.appointments_monthly
cockpit.agent_aliases           cockpit.sales
cockpit.plans                   cockpit.contingencies
cockpit.goals                   cockpit.marketing_metrics
cockpit.forecasts               cockpit.risk_scores
cockpit.anomalies               cockpit.audit_log
```

## Migrations

Applied via Supabase MCP. Migration names:

1. `cockpit_core_schema` — all DDL
2. `cockpit_rls_policies` — row-level security
3. `cockpit_seed_creative_homes` — seed first tenant (communities, agents, goals)

Seed data is **not** committed to this repo. It lives in the Supabase migration history only.

## RLS pattern

Every cockpit table policy:
- `admin` users see everything
- non-admin users see only rows for builders they're mapped to via `cockpit.user_builders`

Helper functions: `cockpit.current_user_is_admin()`, `cockpit.current_user_builder_ids()`.
