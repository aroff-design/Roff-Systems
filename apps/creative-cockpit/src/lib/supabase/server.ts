import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/types/database';

/**
 * Server-side Supabase client for use in Server Components, Route Handlers,
 * and Server Actions. Reads + writes Supabase auth cookies.
 *
 * Scoped to the cockpit schema.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database, 'cockpit'>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      db: { schema: 'cockpit' },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // setAll called from a Server Component — middleware will refresh.
          }
        },
      },
    },
  );
}

/**
 * Service-role client. Bypasses RLS. Use only for trusted server-side jobs
 * (file parsing, scheduled tasks). NEVER expose this client to the browser.
 */
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set');
  }
  return createServerClient<Database, 'cockpit'>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    key,
    {
      db: { schema: 'cockpit' },
      cookies: {
        getAll() {
          return [];
        },
        setAll() {
          // no-op
        },
      },
    },
  );
}
