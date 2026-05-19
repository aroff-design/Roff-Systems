# @roff-systems/core

Shared engine for every builder cockpit. Lives inside the Roff Systems monorepo.

## Modules

| Module | Purpose |
|---|---|
| `parsers/` | Reads source files (xlsx/PDF), writes to cockpit fact tables |
| `normalize/` | Maps messy source-file names to canonical community/agent IDs via alias tables |
| `supabase.ts` | Service-role client factory (server-side only) |
| `types.ts` | Shared types — mirrors the cockpit schema |

## Adding a new parser

1. Create `src/parsers/<source-type>.ts` with a function that takes a buffer + `ParserContext` + Supabase client and returns counts of rows written.
2. Register it in `src/parsers/index.ts` inside the dispatcher switch.
3. Add a filename pattern in `src/parsers/detect.ts` so the dispatcher knows when to call it.
4. If the file references new community/agent name variants, add them to `cockpit.community_aliases` / `cockpit.agent_aliases` via a migration.

## Adding a new builder

No code change. Insert a row into `cockpit.builders` + add their communities/agents/aliases. The parser resolves names against whichever builder's alias map is loaded.
