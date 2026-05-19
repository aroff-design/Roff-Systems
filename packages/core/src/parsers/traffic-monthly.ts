/**
 * Parser: monthly traffic xlsx
 *
 * Source file structure (verified from Jan–May 2026 Creative Homes files):
 *   - Sheet "Traffic Report": pre-aggregated monthly totals by community
 *     and by sales agent. Rows 5–16 = communities, rows 24–36 = agents.
 *   - Sheet "Form Responses (Connected)": raw daily form submissions.
 *
 * We populate cockpit.traffic_monthly from the Traffic Report sheet, and
 * cockpit.traffic_daily from Form Responses.
 */

import * as XLSX from 'xlsx';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ParserContext, ParseWarning } from '../types';
import { resolveAlias } from '../normalize/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

interface TrafficMonthlyResult {
  monthly_rows_written: number;
  daily_rows_written: number;
  warnings: ParseWarning[];
}

export async function parseTrafficMonthly(
  buffer: ArrayBuffer | Buffer,
  ctx: ParserContext,
  supabase: AnyClient,
): Promise<TrafficMonthlyResult> {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  let monthlyWritten = 0;
  let dailyWritten = 0;

  // -------- Traffic Report sheet --------
  const reportSheet = workbook.Sheets['Traffic Report'];
  if (!reportSheet) {
    ctx.warnings.push({
      code: 'missing_sheet',
      message: 'Traffic Report sheet not found in workbook',
    });
  } else {
    const range = XLSX.utils.decode_range(reportSheet['!ref'] ?? 'A1:Z100');
    const matrix: (string | number | Date | null)[][] = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row: (string | number | Date | null)[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = reportSheet[addr];
        row.push(cell ? (cell.v as string | number | Date | null) : null);
      }
      matrix.push(row);
    }

    // Period from A7:B7 (start/end dates)
    const periodStart = toIsoDate(matrix[6]?.[0]);
    const periodEnd = toIsoDate(matrix[6]?.[1]);
    if (!periodStart || !periodEnd) {
      ctx.warnings.push({
        code: 'missing_period',
        message: 'Could not determine reporting period from A7/B7',
      });
    }

    // Community rows: 5–16 (zero-indexed = row indices 5..16).
    // Columns: D=name(3), E=registered(4), F=unregistered(5), G=bbacks(6),
    //          H=self_sched(7), I=osc(8), J=mls(9), K=nter_now(10),
    //          L=total(11), M=price_outs(12)
    const communityRows: Array<Record<string, unknown>> = [];
    for (let r = 5; r <= 16; r++) {
      const row = matrix[r];
      if (!row) continue;
      const rawName = asString(row[3]);
      if (!rawName || rawName.toLowerCase() === 'totals') continue;
      const communityId = resolveAlias(ctx.communityAliasMap, rawName);
      if (!communityId) {
        ctx.warnings.push({
          code: 'unresolved_community',
          message: `Community not in alias map: "${rawName}"`,
        });
        continue;
      }
      communityRows.push({
        builder_id: ctx.builder_id,
        community_id: communityId,
        period_start: periodStart,
        period_end: periodEnd,
        registered: asInt(row[4]),
        unregistered: asInt(row[5]),
        b_backs: asInt(row[6]),
        self_scheduled_appts: asInt(row[7]),
        osc_appts: asInt(row[8]),
        mls_showings: asInt(row[9]),
        nter_now_tours: asInt(row[10]),
        price_outs: asInt(row[12]),
        upload_id: ctx.upload_id,
      });
    }

    // Agent rows: 24–36
    const agentRows: Array<Record<string, unknown>> = [];
    for (let r = 24; r <= 36; r++) {
      const row = matrix[r];
      if (!row) continue;
      const rawName = asString(row[3]);
      if (!rawName || rawName.toLowerCase() === 'totals') continue;
      const agentId = resolveAlias(ctx.agentAliasMap, rawName);
      if (!agentId) {
        ctx.warnings.push({
          code: 'unresolved_agent',
          message: `Agent not in alias map: "${rawName}"`,
        });
        continue;
      }
      agentRows.push({
        builder_id: ctx.builder_id,
        agent_id: agentId,
        period_start: periodStart,
        period_end: periodEnd,
        registered: asInt(row[4]),
        unregistered: asInt(row[5]),
        b_backs: asInt(row[6]),
        self_scheduled_appts: asInt(row[7]),
        osc_appts: asInt(row[8]),
        mls_showings: asInt(row[9]),
        nter_now_tours: asInt(row[10]),
        price_outs: asInt(row[12]),
        samis: asInt(row[13]),
        upload_id: ctx.upload_id,
      });
    }

    // Idempotency: delete any existing rows for this period BEFORE inserting.
    // Each monthly traffic file owns exactly one month; re-uploading replaces
    // that month's data only, leaving other months intact.
    if (periodStart && periodEnd) {
      const { error: delErr } = await supabase
        .from('traffic_monthly')
        .delete()
        .eq('builder_id', ctx.builder_id)
        .eq('period_start', periodStart);
      if (delErr) throw new Error(`traffic_monthly delete (idempotency) failed: ${delErr.message}`);
    }

    // Insert communities + agents separately so PostgREST doesn't pad nulls
    // for keys only one half has (community rows lack samis/agent_id, etc.)
    if (communityRows.length > 0) {
      const { error } = await supabase.from('traffic_monthly').insert(communityRows);
      if (error) throw new Error(`traffic_monthly (community) insert failed: ${error.message}`);
      monthlyWritten += communityRows.length;
    }
    if (agentRows.length > 0) {
      const { error } = await supabase.from('traffic_monthly').insert(agentRows);
      if (error) throw new Error(`traffic_monthly (agent) insert failed: ${error.message}`);
      monthlyWritten += agentRows.length;
    }
  }

  // -------- Form Responses sheet (daily) --------
  const formSheet = workbook.Sheets['Form Responses (Connected)'];
  if (formSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(formSheet, {
      defval: null,
    });
    const dailyRows: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const date = toIsoDate(row['Date of Traffic '] ?? row['Date of Traffic']);
      const rawCommunity = asString(row['Community']);
      const rawAgent = asString(row['Name']);
      if (!date || !rawCommunity) continue;

      const communityId = resolveAlias(ctx.communityAliasMap, rawCommunity);
      const agentId = resolveAlias(ctx.agentAliasMap, rawAgent);

      dailyRows.push({
        builder_id: ctx.builder_id,
        community_id: communityId ?? null,
        agent_id: agentId ?? null,
        traffic_date: date,
        registered: asInt(row['Registered Traffic']),
        unregistered: asInt(row['Unregistered Traffic']),
        b_backs: asInt(row['B-Backs']),
        self_scheduled_appts: asInt(row['Self-Scheduled NEW appts']),
        osc_appts: asInt(row['OSC Appts']),
        mls_showings: asInt(row['MLS Showings']),
        nter_now_tours: asInt(row['Nter Now Tours']),
        price_outs: asInt(row['Price-Outs']),
        sales: asInt(row['Sales (Or Cancels)']),
        samis: asInt(row['SAMIs COMPLETED ']),
        activity_summary: asString(row['Optional Activity Summary']),
        comment: asString(row['Optional Request / Comment ']),
        raw_timestamp: toIsoTimestamp(row['Timestamp']),
        upload_id: ctx.upload_id,
      });
    }

    if (dailyRows.length > 0) {
      // Idempotency: each monthly file's Form Responses sheet covers the
      // entire history of submissions (not just the current month).
      // Delete all existing daily rows for this builder before inserting.
      const { error: delErr } = await supabase
        .from('traffic_daily')
        .delete()
        .eq('builder_id', ctx.builder_id);
      if (delErr) throw new Error(`traffic_daily delete (idempotency) failed: ${delErr.message}`);

      // Chunked insert to avoid payload size limits
      const CHUNK = 500;
      for (let i = 0; i < dailyRows.length; i += CHUNK) {
        const { error } = await supabase
          .from('traffic_daily')
          .insert(dailyRows.slice(i, i + CHUNK));
        if (error) throw new Error(`traffic_daily insert failed: ${error.message}`);
      }
      dailyWritten = dailyRows.length;
    }
  }

  return {
    monthly_rows_written: monthlyWritten,
    daily_rows_written: dailyWritten,
    warnings: ctx.warnings,
  };
}

// ---- Cell coercion helpers ----

function asString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length === 0 ? null : s;
}

function asInt(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function toIsoDate(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    // Excel serial date
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const date = new Date(epoch.getTime() + v * 86400000);
    return date.toISOString().slice(0, 10);
  }
  if (typeof v === 'string') {
    const s = v.trim().replace(/ /g, '');
    if (!s) return null;
    const d = new Date(s);
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
  }
  return null;
}

function toIsoTimestamp(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'number') {
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const date = new Date(epoch.getTime() + v * 86400000);
    return date.toISOString();
  }
  if (typeof v === 'string') {
    const d = new Date(v);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  return null;
}
