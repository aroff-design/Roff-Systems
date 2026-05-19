import { AppShell } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { computeFunnel, DEFAULT_BENCHMARKS } from '@roff-systems/core';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';
import { fmtNum, fmtPct } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const YEAR = 2026;

export default async function FunnelPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const params = await searchParams;
  const period = parsePeriod(params.period ?? 'ytd');

  // Auth + builder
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
      <AppShell title="Funnel">
        <div className="p-8 text-sm text-slate-600">No builder mapping for this user.</div>
      </AppShell>
    );
  }

  // Use service-role client for analytics queries (bypasses RLS)
  const serviceClient = createServiceSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: 'cockpit' },
    },
  );

  // Pull goal for this period
  const { data: goalRow } = await serviceClient
    .from('goals')
    .select('value')
    .eq('builder_id', builderId)
    .eq('year', YEAR)
    .eq('metric', 'net_sales')
    .eq('period', period.goalPeriodKey)
    .is('community_id', null)
    .maybeSingle();
  const salesGoal = (goalRow as { value?: number } | null)?.value;

  const snapshot = await computeFunnel(serviceClient, {
    builder_id: builderId,
    period_start: period.start,
    period_end: period.end,
    sales_goal: salesGoal,
  });

  return (
    <AppShell title="Funnel">
      <div className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Operating Funnel</h1>
            <p className="mt-1 text-sm text-slate-600">
              Web Traffic → Lead → Appt Made → Appt Kept → Sale ·{' '}
              {period.label} ({period.start} → {period.end})
            </p>
          </div>
          <PeriodSelector active={params.period ?? 'ytd'} />
        </header>

        <FunnelVisual stages={snapshot.stages} />

        {snapshot.gap_to_goal && (
          <GapToGoalCard gap={snapshot.gap_to_goal} period={period.label} />
        )}

        <BenchmarksCard />
      </div>
    </AppShell>
  );
}

// ---------- visual components ----------

function FunnelVisual({ stages }: { stages: Awaited<ReturnType<typeof computeFunnel>>['stages'] }) {
  const maxCount = Math.max(...stages.map((s) => s.count), 1);
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-medium">Funnel</h2>
      <p className="mt-1 text-sm text-slate-500">
        Width is proportional to count. Conversion-to-next-stage shown with
        industry benchmark badge.
      </p>
      <div className="mt-6 space-y-3">
        {stages.map((stage, idx) => {
          const widthPct = Math.max(8, Math.round((stage.count / maxCount) * 100));
          const next = stages[idx + 1];
          return (
            <div key={stage.key}>
              <div className="flex items-center gap-4">
                <div className="w-28 shrink-0 text-sm font-medium text-slate-700">
                  {stage.label}
                </div>
                <div className="flex-1">
                  <div
                    className="flex h-12 items-center rounded-md bg-slate-900 px-4 text-white shadow-sm"
                    style={{ width: `${widthPct}%`, minWidth: '80px' }}
                  >
                    <span className="text-xl font-semibold tabular-nums">
                      {fmtNum(stage.count)}
                    </span>
                  </div>
                </div>
              </div>
              {next && (
                <div className="ml-32 mt-1 mb-1 flex items-center gap-3 text-xs">
                  <span className="text-slate-400">↓</span>
                  <ConversionBadge stage={next} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ConversionBadge({
  stage,
}: {
  stage: Awaited<ReturnType<typeof computeFunnel>>['stages'][number];
}) {
  if (stage.conversion_from_prior === null) return null;
  const colorMap = {
    green: 'bg-emerald-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-800',
    red: 'bg-red-100 text-red-800',
    unknown: 'bg-slate-100 text-slate-700',
  } as const;
  const cls = colorMap[stage.health];
  const variance = stage.variance_pp;
  const varianceLabel =
    variance === null
      ? ''
      : ` (${variance > 0 ? '+' : ''}${variance.toFixed(1)}pp vs ${fmtPct(stage.benchmark ?? 0, 1)} bench)`;
  return (
    <span className={`rounded-full px-2 py-0.5 font-medium ${cls}`}>
      {fmtPct(stage.conversion_from_prior, 1)} convert
      <span className="font-normal opacity-75">{varianceLabel}</span>
    </span>
  );
}

function GapToGoalCard({
  gap,
  period,
}: {
  gap: NonNullable<Awaited<ReturnType<typeof computeFunnel>>['gap_to_goal']>;
  period: string;
}) {
  const rows: Array<{ label: string; actual: number; needed: number }> = [
    { label: 'Sales (net)', actual: gap.sales_actual, needed: gap.sales_goal },
    { label: 'Appts Kept', actual: gap.appts_kept_actual, needed: gap.appts_kept_needed + gap.appts_kept_actual },
    { label: 'Leads', actual: gap.leads_actual, needed: gap.leads_needed + gap.leads_actual },
    { label: 'Web Traffic', actual: gap.traffic_actual, needed: gap.traffic_needed + gap.traffic_actual },
  ];

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-medium">Gap to Goal — {period}</h2>
      <p className="mt-1 text-sm text-slate-500">
        Reverse-engineered from sales goal using industry benchmarks (20% appt→sale, 40% lead→appt, 1.5% traffic→lead).
      </p>
      <table className="mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="pb-2 font-medium">Stage</th>
            <th className="pb-2 text-right font-medium">Actual</th>
            <th className="pb-2 text-right font-medium">Needed</th>
            <th className="pb-2 text-right font-medium">Gap</th>
            <th className="pb-2 text-right font-medium">% to Goal</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const gap = Math.max(0, row.needed - row.actual);
            const pct = row.needed > 0 ? row.actual / row.needed : 0;
            return (
              <tr key={row.label} className="border-b border-slate-100">
                <td className="py-2 font-medium text-slate-900">{row.label}</td>
                <td className="py-2 text-right tabular-nums">{fmtNum(row.actual)}</td>
                <td className="py-2 text-right tabular-nums text-slate-600">{fmtNum(row.needed)}</td>
                <td className="py-2 text-right tabular-nums text-slate-600">{fmtNum(gap)}</td>
                <td className="py-2 text-right tabular-nums">
                  <span className={pctClass(pct)}>{fmtPct(pct, 0)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function pctClass(pct: number): string {
  if (pct >= 1) return 'rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800';
  if (pct >= 0.75) return 'rounded-full bg-amber-100 px-2 py-0.5 text-amber-800';
  return 'rounded-full bg-red-100 px-2 py-0.5 text-red-800';
}

function BenchmarksCard() {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-medium">Industry Benchmarks</h2>
      <p className="mt-1 text-sm text-slate-500">
        Source: NHS &ldquo;From Click to Contract&rdquo; framework. Override per-builder in v2.
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: 'Traffic → Lead', value: DEFAULT_BENCHMARKS.traffic_to_lead },
          { label: 'Lead → Appt Made', value: DEFAULT_BENCHMARKS.lead_to_appt_made },
          { label: 'Appt Made → Kept', value: DEFAULT_BENCHMARKS.appt_made_to_kept },
          { label: 'Appt Kept → Sale', value: DEFAULT_BENCHMARKS.appt_kept_to_sale },
        ].map((b) => (
          <div key={b.label} className="rounded-md bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">{b.label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{fmtPct(b.value, 1)}</dd>
          </div>
        ))}
      </dl>
    </section>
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

// ---------- period parsing ----------

interface ParsedPeriod {
  label: string;
  start: string;
  end: string;
  goalPeriodKey: string;
}

function parsePeriod(p: string): ParsedPeriod {
  const yr = YEAR;
  switch (p.toLowerCase()) {
    case 'q1':
      return { label: `Q1 ${yr}`, start: iso(yr, 1, 1), end: iso(yr, 3, 31), goalPeriodKey: 'q1' };
    case 'q2':
      return { label: `Q2 ${yr}`, start: iso(yr, 4, 1), end: iso(yr, 6, 30), goalPeriodKey: 'q2' };
    case 'q3':
      return { label: `Q3 ${yr}`, start: iso(yr, 7, 1), end: iso(yr, 9, 30), goalPeriodKey: 'q3' };
    case 'q4':
      return { label: `Q4 ${yr}`, start: iso(yr, 10, 1), end: iso(yr, 12, 31), goalPeriodKey: 'q4' };
    case 'ytd':
    default:
      return {
        label: `${yr} YTD`,
        start: iso(yr, 1, 1),
        end: iso(yr, 12, 31),
        goalPeriodKey: 'annual',
      };
  }
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
