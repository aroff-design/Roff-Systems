import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { fmtNum } from '@/lib/utils';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

export default async function DashboardHome() {
  const supabase = await createClient();

  const [{ data: builders }, { data: communities }, { data: agents }] = await Promise.all([
    supabase.from('builders').select('id, slug, name').eq('active', true).order('name'),
    supabase.from('communities').select('id').eq('active', true),
    supabase.from('agents').select('id').eq('active', true),
  ]);

  // Quick row counts via service client (read-only summary)
  const serviceClient = createServiceSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: 'cockpit' },
    },
  );
  const [
    { count: trafficCount },
    { count: leadsCount },
    { count: apptsCount },
    { count: salesCount },
  ] = await Promise.all([
    serviceClient.from('traffic_monthly').select('id', { count: 'exact', head: true }),
    serviceClient.from('leads').select('id', { count: 'exact', head: true }),
    serviceClient.from('appointments_monthly').select('id', { count: 'exact', head: true }),
    serviceClient.from('sales').select('id', { count: 'exact', head: true }),
  ]);

  return (
    <AppShell title="Overview">
      <div className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Operating snapshot. Open the Funnel view for the full Click → Contract picture.
          </p>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Builders" value={builders?.length ?? 0} />
          <StatCard label="Communities" value={communities?.length ?? 0} />
          <StatCard label="Agents" value={agents?.length ?? 0} />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-slate-500">
            Data loaded
          </h2>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard label="Traffic rows" value={trafficCount ?? 0} sub="monthly + per-agent" />
            <StatCard label="Leads rows" value={leadsCount ?? 0} sub="OSC report" />
            <StatCard label="Appts rows" value={apptsCount ?? 0} sub="OSC report" />
            <StatCard label="Sales rows" value={salesCount ?? 0} sub="sales log" />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-medium">Quick links</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href="/funnel" className="text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-900">
                Funnel view → see Traffic → Lead → Appt → Sale conversions
              </Link>
            </li>
            <li>
              <Link href="/upload" className="text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-900">
                Upload weekly files
              </Link>
            </li>
          </ul>
        </section>
      </div>
    </AppShell>
  );
}

function StatCard({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums">{fmtNum(value)}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
