/**
 * Per-community health analytics.
 *
 * For each active community of a builder, computes traffic, appts, sales,
 * conversion rate (traffic → sale), and goal pacing. Uses the same
 * industry benchmarks as the funnel module but applied at community grain.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_BENCHMARKS, type HealthStatus } from './funnel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

export interface CommunityHealth {
  community_id: string;
  community_name: string;
  market: string | null;
  state: string | null;
  product_type: string | null;
  // Activity
  traffic: number;          // registered + unregistered + appts + showings + tours from traffic_monthly
  appts_kept: number;       // from appointments_monthly (community_id matched)
  sales: number;            // count of non-cancel sales
  cancels: number;          // count of canceled sales
  net_volume: number;       // sum of price for non-cancel sales
  // Conversion (sales / traffic)
  sales_per_100_traffic: number | null;
  health: HealthStatus;     // RAG based on conversion vs. median
  // Goal pacing
  annual_goal: number | null;
  pct_to_goal: number | null; // sales / annual_goal
}

export interface CommunityHealthSnapshot {
  builder_id: string;
  period_start: string;
  period_end: string;
  rows: CommunityHealth[];
}

export async function computeCommunityHealth(
  supabase: AnyClient,
  args: {
    builder_id: string;
    period_start: string;
    period_end: string;
    year?: number;
  },
): Promise<CommunityHealthSnapshot> {
  const year = args.year ?? new Date(args.period_start).getUTCFullYear();

  // Pull communities + raw activity in parallel
  const [{ data: communities }, { data: traffic }, { data: appts }, { data: sales }, { data: goals }] =
    await Promise.all([
      supabase
        .from('communities')
        .select('id, canonical_name, market, state, product_type')
        .eq('builder_id', args.builder_id)
        .eq('active', true)
        .order('canonical_name'),
      supabase
        .from('traffic_monthly')
        .select(
          'community_id, registered, unregistered, b_backs, self_scheduled_appts, osc_appts, mls_showings, nter_now_tours, price_outs',
        )
        .eq('builder_id', args.builder_id)
        .not('community_id', 'is', null)
        .gte('period_start', args.period_start)
        .lte('period_end', args.period_end),
      supabase
        .from('appointments_monthly')
        .select('community_id, appts_made, appts_kept')
        .eq('builder_id', args.builder_id)
        .not('community_id', 'is', null)
        .gte('period_start', args.period_start)
        .lte('period_end', args.period_end),
      supabase
        .from('sales')
        .select('community_id, is_cancel, price')
        .eq('builder_id', args.builder_id)
        .not('community_id', 'is', null)
        .gte('pa_date', args.period_start)
        .lte('pa_date', args.period_end),
      supabase
        .from('goals')
        .select('community_id, value, period')
        .eq('builder_id', args.builder_id)
        .eq('year', year)
        .eq('metric', 'net_sales')
        .eq('period', 'annual')
        .not('community_id', 'is', null),
    ]);

  type TrafficRow = {
    community_id: string;
    registered: number;
    unregistered: number;
    b_backs: number;
    self_scheduled_appts: number;
    osc_appts: number;
    mls_showings: number;
    nter_now_tours: number;
    price_outs: number;
  };
  type ApptRow = { community_id: string; appts_made: number; appts_kept: number };
  type SaleRow = { community_id: string; is_cancel: boolean; price: number | null };
  type GoalRow = { community_id: string; value: number; period: string };

  // Aggregate by community_id
  const trafficByCommunity = new Map<string, number>();
  for (const row of (traffic ?? []) as TrafficRow[]) {
    const t =
      (row.registered ?? 0) +
      (row.unregistered ?? 0) +
      (row.self_scheduled_appts ?? 0) +
      (row.osc_appts ?? 0) +
      (row.mls_showings ?? 0) +
      (row.nter_now_tours ?? 0);
    trafficByCommunity.set(
      row.community_id,
      (trafficByCommunity.get(row.community_id) ?? 0) + t,
    );
  }

  const apptsByCommunity = new Map<string, number>();
  for (const row of (appts ?? []) as ApptRow[]) {
    apptsByCommunity.set(
      row.community_id,
      (apptsByCommunity.get(row.community_id) ?? 0) + (row.appts_kept ?? 0),
    );
  }

  const salesByCommunity = new Map<string, { net: number; cancel: number; volume: number }>();
  for (const row of (sales ?? []) as SaleRow[]) {
    const cur = salesByCommunity.get(row.community_id) ?? { net: 0, cancel: 0, volume: 0 };
    if (row.is_cancel) cur.cancel++;
    else {
      cur.net++;
      cur.volume += Number(row.price ?? 0);
    }
    salesByCommunity.set(row.community_id, cur);
  }

  const goalByCommunity = new Map<string, number>();
  for (const row of (goals ?? []) as GoalRow[]) {
    goalByCommunity.set(row.community_id, Number(row.value));
  }

  // Build rows
  const rows: CommunityHealth[] = (communities ?? []).map(
    (c: {
      id: string;
      canonical_name: string;
      market: string | null;
      state: string | null;
      product_type: string | null;
    }) => {
      const t = trafficByCommunity.get(c.id) ?? 0;
      const ak = apptsByCommunity.get(c.id) ?? 0;
      const s = salesByCommunity.get(c.id) ?? { net: 0, cancel: 0, volume: 0 };
      const conv = t > 0 ? (s.net / t) * 100 : null;
      const goal = goalByCommunity.get(c.id) ?? null;
      const pctToGoal = goal && goal > 0 ? s.net / goal : null;

      return {
        community_id: c.id,
        community_name: c.canonical_name,
        market: c.market,
        state: c.state,
        product_type: c.product_type,
        traffic: t,
        appts_kept: ak,
        sales: s.net,
        cancels: s.cancel,
        net_volume: s.volume,
        sales_per_100_traffic: conv,
        health: 'unknown',
        annual_goal: goal,
        pct_to_goal: pctToGoal,
      };
    },
  );

  // Health scoring: compare each community's conversion to the portfolio median.
  // Green = above median + has activity; amber = below median; red = no sales despite traffic;
  // unknown = no traffic recorded.
  const conversions = rows
    .map((r) => r.sales_per_100_traffic)
    .filter((v): v is number => v !== null && v > 0);
  let median: number | null = null;
  if (conversions.length > 0) {
    const sorted = conversions.slice().sort((a, b) => a - b);
    median = sorted[Math.floor(sorted.length / 2)] ?? null;
  }

  for (const row of rows) {
    if (row.traffic === 0) {
      row.health = 'unknown';
    } else if (row.sales === 0) {
      row.health = 'red';
    } else if (median !== null && row.sales_per_100_traffic !== null) {
      if (row.sales_per_100_traffic >= median) row.health = 'green';
      else if (row.sales_per_100_traffic >= median * 0.5) row.health = 'amber';
      else row.health = 'red';
    } else {
      row.health = 'unknown';
    }
  }

  // Sort: by traffic descending so the biggest-attention communities are at top
  rows.sort((a, b) => b.traffic - a.traffic);

  return {
    builder_id: args.builder_id,
    period_start: args.period_start,
    period_end: args.period_end,
    rows,
  };
}

export { DEFAULT_BENCHMARKS };
