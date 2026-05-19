# Decision Records

Append-only log of meaningful technical decisions.

## 2026-05-18 — Monorepo, not multi-repo
**Decision:** One repo with `apps/*` and `packages/*` subdirectories. Not separate repos per product.
**Why:** Shared engine (`packages/core`) reused across every builder cockpit. New cockpits ship in ~1 week instead of 3 because the data layer is already done.
**Alternatives considered:** Separate repo per product (rejected — duplicate engine code, harder to share fixes).

## 2026-05-18 — Schema isolation in shared backend database
**Decision:** Cockpit lives in its own Postgres schema (`cockpit`) inside an existing shared Supabase project. The existing product's `public` schema stays untouched.
**Why:** One database, two products coexist. Shared auth. Cheaper. Standard Postgres multi-product pattern. If we ever need to split, schema-level extraction is mechanical.
**Alternatives considered:** Separate Supabase project (rejected — duplicate auth, two bills).

## 2026-05-18 — Render for hosting, Cloudflare for DNS + CDN
**Decision:** Next.js web service hosted on Render. Cloudflare handles DNS + CDN + security only.
**Why:** Each tool used for what it does best. Render runs full Next.js server-side rendering with no edge runtime constraints. Cloudflare gives us speed and security without forcing the app architecture into Workers' limits.
**Alternatives considered:** Cloudflare Pages (rejected — Workers runtime constraints awkward for Node server-side features); Streamlit on Render (rejected — looks like a data tool, not a SaaS product).

## 2026-05-18 — Multi-tenant from row 1
**Decision:** Every fact table carries `builder_id`. RLS policies enforce per-tenant access via `user_builders` mapping table.
**Why:** Shipping new builder cockpits should be a config change, not a code change. Single codebase, single database, isolated data per tenant.
