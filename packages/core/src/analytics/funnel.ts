/**
 * Funnel analytics.
 *
 * Models the operating funnel defined in the New Home Star "From Click to
 * Contract" framework:
 *
 *   Web Traffic → Lead → Appointment Made → Appointment Kept → Sale
 *
 * Each stage has an industry-standard conversion rate to the NEXT stage,
 * used as benchmarks for color-coded health scoring:
 *
 *   Traffic → Lead         : 1.5%
 *   Lead    → Appt Made    : 40%
 *   Appt    → Appt Kept    : 90%  (NHS internal target; not in deck)
 *   Appt    → Sale         : 20%
 *
 * Reverse engineering (for "gap to goal" math):
 *
 *   Sales goal ÷ 20%  = Appts kept needed
 *   Appts     ÷ 40%   = Leads needed
 *   Leads     ÷ 1.5%  = Web traffic needed
 */

import type { SupabaseClient } from '@supabase/supabase-js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

export interface IndustryBenchmarks {
  /** Web traffic → lead form submission (default 1.5%) */
  traffic_to_lead: number;
  /** Lead → appointment made (default 40%) */
  lead_to_appt_made: number;
  /** Appt made → appt kept (default 90%) */
  appt_made_to_kept: number;
  /** Appt kept → sale (default 20%) */
  appt_kept_to_sale: number;
}

export const DEFAULT_BENCHMARKS: IndustryBenchmarks = {
  traffic_to_lead: 0.015,
  lead_to_appt_made: 0.4,
  appt_made_to_kept: 0.9,
  appt_kept_to_sale: 0.2,
};

export type HealthStatus = 'green' | 'amber' | 'red' | 'unknown';

export interface FunnelStage {
  key: 'web_traffic' | 'lead' | 'appt_made' | 'appt_kept' | 'sale';
  label: string;
  count: number;
  /** % of the prior stage that reached this stage. Null for the top of funnel. */
  conversion_from_prior: number | null;
  /** Industry-standard benchmark for the conversion_from_prior. Null for top. */
  benchmark: number | null;
  /** Variance vs. benchmark, in percentage points. Null for top. */
  variance_pp: number | null;
  /** R/A/G health: green if ≥ benchmark, amber if 50-100% of benchmark, red if <50%. */
  health: HealthStatus;
}

export interface GapToGoal {
  sales_goal: number;
  sales_actual: number;
  sales_gap: number;
  /** Working backward from sales_gap using benchmark rates. */
  appts_kept_needed: number;
  leads_needed: number;
  traffic_needed: number;
  /** And what we currently have, so the UI can show "X of Y" pacing. */
  appts_kept_actual: number;
  leads_actual: number;
  traffic_actual: number;
}

export interface FunnelSnapshot {
  builder_id: string;
  period_start: string;
  period_end: string;
  benchmarks: IndustryBenchmarks;
  stages: FunnelStage[];
  gap_to_goal?: GapToGoal;
}

/**
 * Compute a funnel snapshot for one builder over an arbitrary date range.
 * If `goal` is provided, also returns a gap-to-goal breakdown working
 * backward through the benchmarks.
 */
export async function computeFunnel(
  supabase: AnyClient,
  args: {
    builder_id: string;
    period_start: string; // ISO date
    period_end: string;   // ISO date
    benchmarks?: IndustryBenchmarks;
    sales_goal?: number;
  },
): Promise<FunnelSnapshot> {
  const bench = args.benchmarks ?? DEFAULT_BENCHMARKS;

  // ---- Pull raw counts in parallel ----
  const [
    { data: webTrafficRows },
    { data: leadRows },
    { data: apptRows },
    { data: salesRows, count: salesCount },
  ] = await Promise.all([
    // Web traffic — sum of org-level appointments_monthly rows is a proxy
    // for now; the Summary sheet doesn't write web traffic into a table.
    // TODO: write Summary "Website Traffic" line into a metric table for true
    // web-traffic counts. For now we use lead source 'Web Form' counts × 100
    // as a rough proxy (or 0 if not present).
    supabase
      .from('leads')
      .select('count')
      .eq('builder_id', args.builder_id)
      .gte('period_start', args.period_start)
      .lte('period_end', args.period_end)
      .ilike('source', '%web form%'),
    supabase
      .from('leads')
      .select('count, source')
      .eq('builder_id', args.builder_id)
      .gte('period_start', args.period_start)
      .lte('period_end', args.period_end),
    supabase
      .from('appointments_monthly')
      .select('appts_made, appts_kept, community_id')
      .eq('builder_id', args.builder_id)
      .gte('period_start', args.period_start)
      .lte('period_end', args.period_end)
      .is('community_id', null), // org-level rows only — community rows would double-count
    supabase
      .from('sales')
      .select('id', { count: 'exact' })
      .eq('builder_id', args.builder_id)
      .eq('is_cancel', false)
      .gte('pa_date', args.period_start)
      .lte('pa_date', args.period_end),
  ]);

  const webTraffic = sumField<{ count: number }>(webTrafficRows, 'count');
  const totalLeads = sumField<{ count: number; source?: string }>(leadRows, 'count');
  const apptsMade = sumField<{ appts_made: number }>(apptRows, 'appts_made');
  const apptsKept = sumField<{ appts_kept: number }>(apptRows, 'appts_kept');
  const sales = salesCount ?? (salesRows?.length ?? 0);

  const stages: FunnelStage[] = [
    {
      key: 'web_traffic',
      label: 'Web Traffic',
      count: webTraffic,
      conversion_from_prior: null,
      benchmark: null,
      variance_pp: null,
      health: 'unknown',
    },
    buildStage('lead', 'Leads', totalLeads, webTraffic, bench.traffic_to_lead),
    buildStage('appt_made', 'Appts Made', apptsMade, totalLeads, bench.lead_to_appt_made),
    buildStage('appt_kept', 'Appts Kept', apptsKept, apptsMade, bench.appt_made_to_kept),
    buildStage('sale', 'Sales', sales, apptsKept, bench.appt_kept_to_sale),
  ];

  const snapshot: FunnelSnapshot = {
    builder_id: args.builder_id,
    period_start: args.period_start,
    period_end: args.period_end,
    benchmarks: bench,
    stages,
  };

  if (args.sales_goal !== undefined && args.sales_goal > 0) {
    const gap = Math.max(0, args.sales_goal - sales);
    snapshot.gap_to_goal = {
      sales_goal: args.sales_goal,
      sales_actual: sales,
      sales_gap: gap,
      appts_kept_needed: Math.ceil(gap / bench.appt_kept_to_sale),
      leads_needed: Math.ceil(gap / bench.appt_kept_to_sale / bench.lead_to_appt_made),
      traffic_needed: Math.ceil(
        gap / bench.appt_kept_to_sale / bench.lead_to_appt_made / bench.traffic_to_lead,
      ),
      appts_kept_actual: apptsKept,
      leads_actual: totalLeads,
      traffic_actual: webTraffic,
    };
  }

  return snapshot;
}

// -------- helpers --------

function sumField<T extends Record<string, unknown>>(
  rows: T[] | null | undefined,
  field: keyof T,
): number {
  if (!rows) return 0;
  return rows.reduce((acc, r) => {
    const v = r[field];
    return acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  }, 0);
}

function buildStage(
  key: FunnelStage['key'],
  label: string,
  count: number,
  prior: number,
  benchmark: number,
): FunnelStage {
  const conversion = prior > 0 ? count / prior : null;
  const variance = conversion !== null ? (conversion - benchmark) * 100 : null;
  let health: HealthStatus = 'unknown';
  if (conversion !== null) {
    if (conversion >= benchmark) health = 'green';
    else if (conversion >= benchmark * 0.5) health = 'amber';
    else health = 'red';
  }
  return {
    key,
    label,
    count,
    conversion_from_prior: conversion,
    benchmark,
    variance_pp: variance,
    health,
  };
}
