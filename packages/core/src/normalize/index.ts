import type { SupabaseClient } from '@supabase/supabase-js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

/**
 * Build a fast in-memory lookup from any known alias (or canonical name)
 * to the canonical entity id, for one builder.
 *
 * Lookup is case- and whitespace-insensitive.
 */
export async function loadCommunityAliasMap(
  supabase: AnyClient,
  builderId: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  const { data: communities, error: cErr } = await supabase
    .from('communities')
    .select('id, canonical_name')
    .eq('builder_id', builderId);
  if (cErr) throw cErr;
  for (const c of communities ?? []) {
    map.set(normalizeKey(c.canonical_name), c.id);
  }

  const { data: aliases, error: aErr } = await supabase
    .from('community_aliases')
    .select('alias, community_id, communities!inner(builder_id)')
    .eq('communities.builder_id', builderId);
  if (aErr) throw aErr;
  for (const a of (aliases ?? []) as Array<{ alias: string; community_id: string }>) {
    map.set(normalizeKey(a.alias), a.community_id);
  }

  return map;
}

export async function loadAgentAliasMap(
  supabase: AnyClient,
  builderId: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  const { data: agents, error: aErr } = await supabase
    .from('agents')
    .select('id, canonical_name')
    .eq('builder_id', builderId);
  if (aErr) throw aErr;
  for (const a of agents ?? []) {
    map.set(normalizeKey(a.canonical_name), a.id);
  }

  const { data: aliases, error: alErr } = await supabase
    .from('agent_aliases')
    .select('alias, agent_id, agents!inner(builder_id)')
    .eq('agents.builder_id', builderId);
  if (alErr) throw alErr;
  for (const a of (aliases ?? []) as Array<{ alias: string; agent_id: string }>) {
    map.set(normalizeKey(a.alias), a.agent_id);
  }

  return map;
}

/**
 * Lowercase + collapse whitespace + strip non-alphanumeric for fuzzy match.
 * "Oak. Ponds / Lex. Waters" and "oak ponds lex waters" hash to the same key.
 */
export function normalizeKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Resolve a messy source string to a canonical ID via the alias map.
 * Returns undefined if no match — caller should log a warning.
 */
export function resolveAlias(
  map: Map<string, string>,
  raw: string | null | undefined,
): string | undefined {
  const key = normalizeKey(raw);
  if (!key) return undefined;
  if (map.has(key)) return map.get(key);

  // Substring fallback — try if any alias key is a substring of our key
  // (e.g. source has "Oakwood Ponds SF (Phase 2)" but alias is "Oakwood Ponds SF")
  for (const [aliasKey, id] of map) {
    if (aliasKey.length >= 4 && (key.includes(aliasKey) || aliasKey.includes(key))) {
      return id;
    }
  }
  return undefined;
}
