-- Applied to project pjpzadflpkafbcxzenlb on 2026-05-18 via Supabase MCP.
-- See docs/DATABASE.md for full schema documentation.
-- This file is the source-of-truth copy mirrored from the applied migration.

CREATE SCHEMA IF NOT EXISTS cockpit;
COMMENT ON SCHEMA cockpit IS 'Kairo Cockpit product. Multi-tenant builder operating intelligence. Tenant boundary = builder_id.';

-- Full DDL omitted here — see Supabase migration history for canonical version.
-- Tables created: builders, users, user_builders, communities, community_aliases,
-- agents, agent_aliases, plans, weeks, uploads, traffic_monthly, traffic_daily,
-- leads, appointments_monthly, sales, contingencies, marketing_metrics, goals,
-- forecasts, risk_scores, anomalies, audit_log.
