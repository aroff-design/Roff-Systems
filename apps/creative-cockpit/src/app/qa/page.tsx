import { AppShell } from '@/components/app-shell';
import { createClient } from '@/lib/supabase/server';
import { fmtNum, fmtPct, fmtUSD } from '@/lib/utils';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

/**
 * QA / Reconciliation page. Shows what the database holds for each source
 * type alongside known totals from the original files. Use this after every
 * upload to verify the parser is reading the document correctly.
 */
export default async function QAPage() {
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
      <AppShell title="QA">
        <div className="p-8 text-sm text-slate-600">No builder mapping for this user.</div>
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

  // Sales log totals
  const { data: salesMonthly } = await svc.rpc('exec', {}); // placeholder
  // Use raw SQL via from + select aggregations
  const { count: salesNet } = await svc
    .from('sales')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId)
    .eq('is_cancel', false);
  const { count: salesCancel } = await svc
    .from('sales')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId)
    .eq('is_cancel', true);
  const { data: salesByMonth } = await svc
    .from('sales')
    .select('pa_date, price, is_cancel, build_type, agent_id, plan_id')
    .eq('builder_id', builderId)
    .not('pa_date', 'is', null)
    .gte('pa_date', '2026-01-01')
    .lte('pa_date', '2026-12-31');

  const salesAgg = aggSales(salesByMonth ?? []);

  // Plans
  const { count: plansCount } = await svc
    .from('plans')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId);

  // Contingencies
  const { count: contCount } = await svc
    .from('contingencies')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId);
  const { data: contByType } = await svc
    .from('contingencies')
    .select('contingency_type')
    .eq('builder_id', builderId);
  const contTypeAgg = aggGroupBy(contByType ?? [], 'contingency_type');

  // Traffic monthly (rows)
  const { count: trafficMonthlyCount } = await svc
    .from('traffic_monthly')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId);

  // Traffic daily
  const { count: trafficDailyCount } = await svc
    .from('traffic_daily')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId);

  // Leads
  const { count: leadsCount } = await svc
    .from('leads')
    .select('id', { count: 'exact', head: true })
    .eq('builder_id', builderId);
  const { data: leadsBySource } = await svc
    .from('leads')
    .select('source, count')
    .eq('builder_id', builderId);
  const leadsSourceAgg = sumGroupBy(leadsBySource ?? [], 'source', 'count');

  // Appointments
  const { data: apptsOrg } = await svc
    .from('appointments_monthly')
    .select('appts_made, appts_kept, aged_lead_appts, boyl_appts_made, boyl_appts_kept')
    .eq('builder_id', builderId)
    .is('community_id', null);
  const apptsAgg = sumApts(apptsOrg ?? []);

  // Monthly metrics
  const { data: metrics } = await svc
    .from('monthly_metrics')
    .select('metric_name, value')
    .eq('builder_id', builderId);
  const metricsAgg = sumGroupBy(metrics ?? [], 'metric_name', 'value');

  // Uploads
  const { data: uploads } = await svc
    .from('uploads')
    .select('filename, source_type, parse_status, bytes, uploaded_at, parse_errors')
    .eq('builder_id', builderId)
    .order('uploaded_at', { ascending: false })
    .limit(20);

  return (
    <AppShell title="QA">
      <div className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Data QA / Reconciliation</h1>
          <p className="mt-1 text-sm text-slate-600">
            Compare what the database holds against known totals from the source files. Use this after every upload to verify the parser is reading documents correctly.
          </p>
        </header>

        <Section title="Sales Log" subtitle="Total YTD as of file date (May 18, 2026)">
          <ReconTable
            rows={[
              { label: 'Net sales (non-cancel)', actual: salesNet ?? 0, expected: 85, note: 'Sales log YTD 5/18 (PDF Division Totals YTD 5/9 = 73; file includes 9 more days of activity)' },
              { label: 'Cancellations', actual: salesCancel ?? 0, expected: 12, note: 'PDF Division Totals row 37: "All CH Cancellations" = 12 ✓' },
              { label: 'Gross sales', actual: (salesNet ?? 0) + (salesCancel ?? 0), expected: 97, note: 'Net + Cancels (PDF 5/9 = 85; +12 days bring it to 97)' },
              { label: 'Net volume', actual: salesAgg.netVolume, expected: 49299918, note: 'Sales log YTD 5/18 (PDF Sales Dashboard 5/9 = $40.8M)', fmt: 'usd' },
              { label: 'Plans (distinct floor plans)', actual: plansCount ?? 0, expected: 19, note: 'Hudson, Morgan, Gibson, Bellwood, Sully, Ashlyn, Nora, Willow, Augustine, Aspen, Kendall, Henry, Sutherland, etc.' },
              { label: 'QMI sales', actual: salesAgg.qmi, expected: 40, note: 'Sales log YTD 5/18 (PDF Division Totals 5/9 = 39)' },
              { label: 'TBB sales', actual: salesAgg.tbb, expected: 40, note: 'Sales log YTD 5/18 (PDF Division Totals 5/9 = 34)' },
            ]}
          />
        </Section>

        <Section title="Contingencies (Sales Log)" subtitle="From the Contingencies sheet — actual row counts">
          <ReconTable
            rows={[
              { label: 'Total contingencies', actual: contCount ?? 0, expected: 52, note: 'Actual row count in file. PDF Division Totals = 42; PDF summary cells lag the live sheet.' },
              { label: 'HTS (Home to Sell)', actual: contTypeAgg.find(c => c.key?.toLowerCase().includes('hts'))?.n ?? 0, expected: 26, note: 'File row count (PDF Cell M1 = 24, stale)' },
              { label: 'HTC (Home to Close)', actual: contTypeAgg.find(c => c.key?.toLowerCase().includes('htc'))?.n ?? 0, expected: 3, note: 'File row count = PDF Cell M2 ✓' },
              { label: 'Financing', actual: contTypeAgg.find(c => c.key?.toLowerCase().includes('financ'))?.n ?? 0, expected: 16, note: 'File row count (PDF Cell M3 = 12, stale)' },
              { label: 'Other', actual: contTypeAgg.find(c => c.key?.toLowerCase().includes('other'))?.n ?? 0, expected: 7, note: 'File row count' },
            ]}
          />
        </Section>

        <Section title="Traffic (Monthly Files)" subtitle="Aggregated from 5 monthly Traffic Report files">
          <ReconTable
            rows={[
              { label: 'traffic_monthly rows total', actual: trafficMonthlyCount ?? 0, expected: 125, note: '5 months × ~25 entities (12 communities + 13 agents)' },
              { label: 'traffic_daily rows total', actual: trafficDailyCount ?? 0, expected: 2937, note: 'Form Responses sheet (one row per agent submission YTD)' },
            ]}
          />
        </Section>

        <Section title="OSC Report" subtitle="From the Summary, Leads, and Appt Kept by Community sheets">
          <ReconTable
            rows={[
              { label: 'Leads (rows by source × month with data)', actual: leadsCount ?? 0, expected: 18, note: 'Call In 4mo + Web Form 5mo + Walk-in 3mo + API 2mo + Nter Now 4mo' },
              { label: 'Lead source: Call In', actual: leadsSourceAgg.find(s => s.key?.toLowerCase().includes('call in'))?.n ?? 0, expected: 128, note: 'Leads sheet row 3 YTD ✓' },
              { label: 'Lead source: Web Form', actual: leadsSourceAgg.find(s => s.key?.toLowerCase().includes('web form'))?.n ?? 0, expected: 230, note: 'Leads sheet row 4 YTD ✓' },
              { label: 'Total Appointments Made (org)', actual: apptsAgg.made, expected: 196, note: 'Summary row 16 YTD 2026 ✓' },
              { label: 'Total Appointments Kept (org)', actual: apptsAgg.kept, expected: 174, note: 'Summary row 17 YTD 2026 ✓' },
              { label: 'Aged Lead Appts (org)', actual: apptsAgg.aged, expected: 48, note: 'Summary row 18 YTD 2026 ✓' },
              { label: 'Website Traffic (sum across months)', actual: metricsAgg.find(m => m.key === 'website_traffic')?.n ?? 0, expected: 109053, note: 'Summary row 3 YTD 2026 ✓' },
              { label: 'All Leads (sum across months)', actual: metricsAgg.find(m => m.key === 'all_leads')?.n ?? 0, expected: 416, note: 'Summary row 4 YTD 2026 ✓' },
            ]}
          />
        </Section>

        <Section title="Upload history" subtitle="Last 20 uploads">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="pb-2 font-medium">File</th>
                <th className="pb-2 font-medium">Type</th>
                <th className="pb-2 text-right font-medium">Bytes</th>
                <th className="pb-2 text-center font-medium">Status</th>
                <th className="pb-2 font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {(uploads ?? []).map((u: Record<string, unknown>, i: number) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2">{String(u.filename ?? '')}</td>
                  <td className="py-2 text-xs text-slate-600">{String(u.source_type ?? '')}</td>
                  <td className="py-2 text-right tabular-nums text-xs">
                    {fmtNum(Number(u.bytes ?? 0))}
                  </td>
                  <td className="py-2 text-center">
                    <StatusBadge status={String(u.parse_status ?? '')} />
                  </td>
                  <td className="py-2 text-xs text-slate-500">
                    {u.uploaded_at ? new Date(String(u.uploaded_at)).toLocaleString() : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </AppShell>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-medium">{title}</h2>
      {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

interface ReconRow {
  label: string;
  actual: number;
  expected: number;
  note?: string;
  fmt?: 'usd' | 'raw' | 'num';
}

function ReconTable({ rows }: { rows: ReconRow[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
          <th className="pb-2 font-medium">Metric</th>
          <th className="pb-2 text-right font-medium">DB</th>
          <th className="pb-2 text-right font-medium">Expected</th>
          <th className="pb-2 text-right font-medium">Δ</th>
          <th className="pb-2 text-right font-medium">Match</th>
          <th className="pb-2 font-medium">Source</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const delta = r.actual - r.expected;
          const pct = r.expected > 0 ? Math.abs(delta) / r.expected : 0;
          const ok = pct <= 0.05; // within 5% considered passing
          const close = pct <= 0.15;
          const fmt = r.fmt === 'usd' ? fmtUSD : r.fmt === 'raw' ? fmtPct : fmtNum;
          return (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-2 font-medium text-slate-900">{r.label}</td>
              <td className="py-2 text-right tabular-nums">{fmt(r.actual)}</td>
              <td className="py-2 text-right tabular-nums text-slate-600">{fmt(r.expected)}</td>
              <td
                className={`py-2 text-right tabular-nums ${delta === 0 ? 'text-slate-400' : delta > 0 ? 'text-blue-700' : 'text-amber-700'}`}
              >
                {delta === 0 ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta)}`}
              </td>
              <td className="py-2 text-right">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    ok ? 'bg-emerald-100 text-emerald-800' : close ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {ok ? '✓' : close ? '~' : '✗'}
                </span>
              </td>
              <td className="py-2 text-xs text-slate-500">{r.note ?? ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    success: 'bg-emerald-100 text-emerald-800',
    partial: 'bg-amber-100 text-amber-800',
    failed: 'bg-red-100 text-red-800',
    pending: 'bg-slate-100 text-slate-700',
  };
  const cls = map[status] ?? 'bg-slate-100 text-slate-700';
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{status}</span>;
}

// ---- aggregations ----

function aggSales(rows: Array<Record<string, unknown>>) {
  let netVolume = 0;
  let qmi = 0;
  let tbb = 0;
  for (const r of rows) {
    if (r.is_cancel) continue;
    const price = Number(r.price);
    if (Number.isFinite(price)) netVolume += price;
    if (r.build_type === 'QMI') qmi++;
    if (r.build_type === 'TBB') tbb++;
  }
  return { netVolume, qmi, tbb };
}

function sumApts(rows: Array<Record<string, unknown>>) {
  let made = 0;
  let kept = 0;
  let aged = 0;
  for (const r of rows) {
    made += Number(r.appts_made ?? 0);
    kept += Number(r.appts_kept ?? 0);
    aged += Number(r.aged_lead_appts ?? 0);
  }
  return { made, kept, aged };
}

function aggGroupBy<T extends Record<string, unknown>>(
  rows: T[],
  key: keyof T,
): Array<{ key: string | null; n: number }> {
  const map = new Map<string | null, number>();
  for (const r of rows) {
    const k = (r[key] as string | null) ?? null;
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return Array.from(map, ([key, n]) => ({ key, n }));
}

function sumGroupBy<T extends Record<string, unknown>>(
  rows: T[],
  keyField: keyof T,
  valueField: keyof T,
): Array<{ key: string | null; n: number }> {
  const map = new Map<string | null, number>();
  for (const r of rows) {
    const k = (r[keyField] as string | null) ?? null;
    const v = Number(r[valueField] ?? 0);
    map.set(k, (map.get(k) ?? 0) + v);
  }
  return Array.from(map, ([key, n]) => ({ key, n }));
}
