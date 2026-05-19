import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';

export default async function DashboardHome() {
  const supabase = await createClient();

  const [{ data: builders }, { data: communities }, { data: agents }] = await Promise.all([
    supabase.from('builders').select('id, slug, name').eq('active', true).order('name'),
    supabase
      .from('communities')
      .select('id, canonical_name, market, state, product_type')
      .eq('active', true)
      .order('canonical_name')
      .limit(50),
    supabase
      .from('agents')
      .select('id, canonical_name, tier')
      .eq('active', true)
      .order('canonical_name')
      .limit(50),
  ]);

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <header className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Creative Cockpit</h1>
        <p className="mt-2 text-slate-600">
          Operating dashboard scaffold. Data ingestion + L1/L2/L3 views coming online next.
        </p>
      </header>

      <section className="grid gap-6 md:grid-cols-3">
        <StatCard label="Builders" value={builders?.length ?? 0} />
        <StatCard label="Communities" value={communities?.length ?? 0} />
        <StatCard label="Agents" value={agents?.length ?? 0} />
      </section>

      <section className="mt-12 space-y-6">
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-medium">Quick links</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link
                href="/upload"
                className="text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-900"
              >
                Upload this week&apos;s files →
              </Link>
            </li>
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-medium">Build progress</h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            <li>✓ Multi-tenant database schema (22 tables, RLS enabled)</li>
            <li>✓ Creative Homes seed data (communities, agents, goals)</li>
            <li>✓ Next.js scaffold + Supabase Auth (magic link)</li>
            <li>○ File upload + parsers (next)</li>
            <li>○ L2 Operator Cockpit dashboards</li>
            <li>○ L1 Exec One-Pager PDF</li>
            <li>○ L3 VP Strategic view + scenario planner</li>
            <li>○ Embedded Claude chat panel</li>
          </ul>
        </div>
      </section>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="text-sm text-slate-600">{label}</div>
      <div className="mt-2 text-3xl font-semibold">{value}</div>
    </div>
  );
}
