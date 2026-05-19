import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/lib/types/database';

/**
 * Browser-side Supabase client.
 * Scoped to the cockpit schema so .from() calls hit cockpit.* tables.
 */
export function createClient() {
  return createBrowserClient<Database, 'cockpit'>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { db: { schema: 'cockpit' } },
  );
}
