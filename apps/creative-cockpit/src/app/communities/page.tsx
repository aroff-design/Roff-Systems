import { AppShell } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { computeCommunityHealth, type CommunityHealth, type HealthStatus } from '@roff-systems/core';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';
import { fmtNum, fmtPct, fmtUSD, cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const YEAR = 2026;

export default async function CommunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const params = await searchParams;
  const period = parsePeriod(params.period ?? 'ytd');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: ubRow } = await supabase
    .from('user_builders')
    .select('builder_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  const builderId = (ubRow as { builder_id?: string } | null)?.builder_id;
  if (!builderId) {
    return (
      <AppShell title="Communities">
        <div className="p-8 text-sm text-slate-600">No builder mapping.</div>
      </AppShell>
    );
  }

  const svc = createServiceSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: 'cockpit' },
    },
  );

  const snapshot = await computeCommunityHealth(svc, {
    builder_id: builderId,
    period_start: period.start,
    period_end: period.end,
    year: YEAR,
  });

  // Portfolio totals for the summary tiles
  const totals = snapshot.rows.reduce(
    (acc, r) => {
      acc.traffic += r.traffic;
      acc.appts += r.appts_kept;
      acc.sales += r.sales;
      acc.cancels += r.cancels;
      acc.volume += r.net_volume;
      if (r.annual_goal !== null) acc.goal += r.annual_goal;
      return acc;
    },
    { traffic: 0, appts: 0, sales: 0, cancels: 0, volume: 0, goal: 0 },
  );

  const portfolioConv =
    totals.traffic > 0 ? (totals.sales / totals.traffic) * 100 : 0;
  const portfolioPct = totals.goal > 0 ? totals.sales / totals.goal : 0;

  return (
    <AppShell title="Communities">
      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Community Health</h1>
            <p className="mt-1 text-sm text-slate-600">
              Traffic, appts, sales, and conversion per community for {period.label}. R/A/G
              based on conversion rate vs. portfolio median (≥ median = green, &lt; half median = red).
            </p>
          </div>
          <PeriodSelector active={params.period ?? 'ytd'} />
        </header>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatTile label="Communities" value={snapshot.rows.length} />
          <StatTile label="Total Traffic" value={totals.traffic} />
          <StatTile label="Appts Kept" value={totals.appts} />
          <StatTile
            label="Net Sales"
            value={totals.sales}
            sub={totals.goal > 0 ? `${fmtPct(portfolioPct, 0)} of ${fmtNum(totals.goal)} goal` : undefined}
          />
          <StatTile
            label="Conversion"
            value={portfolioConv}
            fmt="pct1"
            sub="sales per 100 traffic"
          />
        </section>

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2 font-medium">Community</th>
                <th className="px-3 py-2 text-left font-medium">Market</th>
                <th className="px-3 py-2 text-right font-medium">Traffic</th>
                <th className="px-3 py-2 text-right font-medium">Appts Kept</th>
                <th className="px-3 py-2 text-right font-medium">Sales</th>
                <th className="px-3 py-2 text-right font-medium">Cancels</th>
                <th className="px-3 py-2 text-right font-medium">Net Vol.</th>
                <th className="px-3 py-2 text-right font-medium">Conv %</th>
                <th className="px-3 py-2 text-right font-medium">Goal</th>
                <th className="px-3 py-2 text-right font-medium">% Goal</th>
                <th className="px-3 py-2 text-center font-medium">Health</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.rows.map((r) => (
                <CommunityRow key={r.community_id} row={r} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-50 text-sm font-medium">
                <td className="px-4 py-2">Total</td>
                <td className="px-3 py-2"></td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNum(totals.traffic)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNum(totals.appts)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNum(totals.sales)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                  {fmtNum(totals.cancels)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtUSD(totals.volume)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtPct(portfolioConv / 100, 1)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNum(totals.goal)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {totals.goal > 0 ? fmtPct(portfolioPct, 0) : '—'}
                </td>
                <td className="px-3 py-2"></td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-medium text-slate-700">How to read this</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-600">
            <li><strong>Traffic</strong> = registered + unregistered + self-sched + OSC appts + MLS showings + Nter Now tours (excludes B-Backs to avoid double-counting return visitors)</li>
            <li><strong>Conv %</strong> = net sales ÷ traffic × 100. Industry benchmarks suggest 1–3% for a healthy traffic-to-sale rate</li>
            <li><strong>Health</strong>: Green ≥ portfolio median conversion · Amber ≥ half-median · Red &lt; half-median or zero sales · Gray no traffic recorded</li>
            <li><strong>Outliers</strong>: communities with high traffic but low conversion (red) are where coaching attention goes first</li>
          </ul>
        </section>
      </div>
    </AppShell>
  );
}

function CommunityRow({ row }: { row: CommunityHealth }) {
  return (
    <tr className="border-b border-slate-100 hover:bg-slate-50">
      <td className="px-4 py-2 font-medium text-slate-900">{row.community_name}</td>
      <td className="px-3 py-2 text-xs text-slate-500">
        {row.market}
        {row.state ? `, ${row.state}` : ''}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.traffic)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.appts_kept)}</td>
      <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtNum(row.sales)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-500">
        {row.cancels > 0 ? fmtNum(row.cancels) : '—'}
      </td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
        {row.net_volume > 0 ? fmtUSD(row.net_volume) : '—'}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">
        {row.sales_per_100_traffic !== null
          ? fmtPct(row.sales_per_100_traffic / 100, 1)
          : '—'}
      </td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
        {row.annual_goal !== null ? fmtNum(row.annual_goal) : '—'}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">
        {row.pct_to_goal !== null ? (
          <span className={pctClass(row.pct_to_goal)}>{fmtPct(row.pct_to_goal, 0)}</span>
        ) : (
          '—'
        )}
      </td>
      <td className="px-3 py-2 text-center">
        <HealthPill health={row.health} />
      </td>
    </tr>
  );
}

function HealthPill({ health }: { health: HealthStatus }) {
  const map = {
    green: 'bg-emerald-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-800',
    red: 'bg-red-100 text-red-800',
    unknown: 'bg-slate-100 text-slate-500',
  } as const;
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', map[health])}>
      {health === 'unknown' ? '—' : health}
    </span>
  );
}

function pctClass(pct: number): string {
  if (pct >= 1) return 'rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800';
  if (pct >= 0.5) return 'rounded-full bg-amber-100 px-2 py-0.5 text-amber-800';
  return 'rounded-full bg-red-100 px-2 py-0.5 text-red-800';
}

function StatTile({
  label,
  value,
  fmt,
  sub,
}: {
  label: string;
  value: number;
  fmt?: 'pct1' | 'num';
  sub?: string;
}) {
  const display =
    fmt === 'pct1' ? `${value.toFixed(1)}%` : fmtNum(value);
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{display}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function PeriodSelector({ active }: { active: string }) {
  const options = [
    { key: 'ytd', label: 'YTD' },
    { key: 'q1', label: 'Q1' },
    { key: 'q2', label: 'Q2' },
    { key: 'q3', label: 'Q3' },
    { key: 'q4', label: 'Q4' },
  ];
  return (
    <div className="inline-flex rounded-md border border-slate-200 bg-white text-sm shadow-sm">
      {options.map((o) => (
        <a
          key={o.key}
          href={`?period=${o.key}`}
          className={`px-3 py-1.5 first:rounded-l-md last:rounded-r-md border-r border-slate-200 last:border-r-0 ${
            active === o.key ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'
          }`}
        >
          {o.label}
        </a>
      ))}
    </div>
  );
}

function parsePeriod(p: string): { label: string; start: string; end: string } {
  switch (p.toLowerCase()) {
    case 'q1':
      return { label: 'Q1 2026', start: '2026-01-01', end: '2026-03-31' };
    case 'q2':
      return { label: 'Q2 2026', start: '2026-04-01', end: '2026-06-30' };
    case 'q3':
      return { label: 'Q3 2026', start: '2026-07-01', end: '2026-09-30' };
    case 'q4':
      return { label: 'Q4 2026', start: '2026-10-01', end: '2026-12-31' };
    case 'ytd':
    default:
      return { label: '2026 YTD', start: '2026-01-01', end: '2026-12-31' };
  }
}
