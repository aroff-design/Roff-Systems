/**
 * Parser: OSC report xlsx
 *
 * Source file structure (verified from "2026 Creative Homes OSC Report"):
 *   - Summary sheet: monthly KPI table — leads, appts made/kept, sales,
 *     conversion percentages, call answer rate.
 *   - Leads sheet: lead counts by source (Call In, Web Form, walk in,
 *     API, Nter Now) by month.
 *   - Appt Kept by Community sheet: kept appts per community per month.
 *   - Online Sales By Community: online sales per community per month.
 *   - Total Company Sales by Community: total (NBF + non-NBF) per community per month.
 *
 * Writes to:
 *   - cockpit.leads (one row per source × month with the count)
 *   - cockpit.appointments_monthly (one row per community × month with
 *     made + kept + aged + BOYL counts)
 *
 * Notes:
 *   - The Summary sheet has appt totals at the org level. We use the
 *     "Appt Kept by Community" sheet for community-level appts and the
 *     Summary sheet for org-wide totals (community_id NULL).
 */

import * as XLSX from 'xlsx';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ParserContext, ParseWarning } from '../types';
import { resolveAlias } from '../normalize/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

interface OscReportResult {
  leads_rows_written: number;
  appointments_rows_written: number;
  monthly_metrics_rows_written: number;
  warnings: ParseWarning[];
}

/** Month label → 1-indexed month number. */
const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Try to infer the report year from the workbook. The Creative file uses
 * "2026" in the filename and sheet names; we fall back to the current year
 * if nothing's detectable.
 */
function inferReportYear(workbook: XLSX.WorkBook): number {
  for (const sheetName of workbook.SheetNames) {
    const yr = sheetName.match(/20\d{2}/);
    if (yr) return Number(yr[0]);
  }
  return new Date().getFullYear();
}

export async function parseOscReport(
  buffer: ArrayBuffer | Buffer,
  ctx: ParserContext,
  supabase: AnyClient,
): Promise<OscReportResult> {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const year = inferReportYear(workbook);

  // Idempotency: OSC report is a YTD file, fully replaces prior OSC data
  // for this builder. monthly_metrics is upserted (not deleted) because the
  // unique constraint handles it naturally.
  const { error: leadsDelErr } = await supabase
    .from('leads')
    .delete()
    .eq('builder_id', ctx.builder_id);
  if (leadsDelErr) throw new Error(`leads delete (idempotency) failed: ${leadsDelErr.message}`);
  const { error: apptsDelErr } = await supabase
    .from('appointments_monthly')
    .delete()
    .eq('builder_id', ctx.builder_id);
  if (apptsDelErr)
    throw new Error(`appointments_monthly delete (idempotency) failed: ${apptsDelErr.message}`);

  // ----- Build matrices for the sheets we use -----
  const summaryMatrix = sheetMatrix(workbook.Sheets['Summary']);
  const leadsMatrix = sheetMatrix(workbook.Sheets['Leads']);
  const apptCommunityMatrix = sheetMatrix(workbook.Sheets['Appt Kept by Community']);

  let leadsRows: Array<Record<string, unknown>> = [];
  let apptsRows: Array<Record<string, unknown>> = [];
  let metricRows: Array<Record<string, unknown>> = [];

  // -------- Leads by source --------
  // Sheet structure: header row 2 has month labels in cols 1..12; col 0 = source label
  if (leadsMatrix.length > 0) {
    const headerRow = findFirstRowWith(leadsMatrix, 'Jan') ?? leadsMatrix[2];
    if (headerRow) {
      const monthCols = buildMonthColumnMap(headerRow);
      for (let r = 0; r < leadsMatrix.length; r++) {
        const row = leadsMatrix[r];
        if (!row) continue;
        const sourceLabel = asString(row[0]);
        if (!sourceLabel) continue;
        // Skip header + totals rows
        const lower = sourceLabel.toLowerCase().trim();
        if (
          lower === 'lead source:' ||
          lower === 'lead source (summary)' ||
          lower.includes('total leads')
        ) {
          continue;
        }
        for (const [monthIdx, colIdx] of monthCols) {
          const count = asInt(row[colIdx]);
          if (count === 0) continue;
          const { start, end } = monthRange(year, monthIdx);
          leadsRows.push({
            builder_id: ctx.builder_id,
            period_start: start,
            period_end: end,
            source: sourceLabel,
            count,
            upload_id: ctx.upload_id,
          });
        }
      }
    }
  }

  // -------- Appts kept by community --------
  if (apptCommunityMatrix.length > 0) {
    const headerRow = findFirstRowWith(apptCommunityMatrix, 'Jan') ?? apptCommunityMatrix[1];
    if (headerRow) {
      const monthCols = buildMonthColumnMap(headerRow);
      for (let r = 0; r < apptCommunityMatrix.length; r++) {
        const row = apptCommunityMatrix[r];
        if (!row) continue;
        const rawCommunity = asString(row[0]);
        if (!rawCommunity) continue;
        const lower = rawCommunity.toLowerCase().trim();
        if (lower === 'appt by community' || lower.includes('total') || lower === '') continue;

        const communityId = resolveAlias(ctx.communityAliasMap, rawCommunity);
        if (!communityId) {
          ctx.warnings.push({
            code: 'unresolved_community',
            message: `OSC report community not in alias map: "${rawCommunity}"`,
          });
          continue;
        }

        for (const [monthIdx, colIdx] of monthCols) {
          const kept = asInt(row[colIdx]);
          if (kept === 0) continue;
          const { start, end } = monthRange(year, monthIdx);
          apptsRows.push({
            builder_id: ctx.builder_id,
            community_id: communityId,
            period_start: start,
            period_end: end,
            appts_made: 0,
            appts_kept: kept,
            aged_lead_appts: 0,
            boyl_appts_made: 0,
            boyl_appts_kept: 0,
            upload_id: ctx.upload_id,
          });
        }
      }
    }
  }

  // -------- Org-level totals from Summary sheet --------
  // Summary structure: each metric row has its label in col 0, monthly values in cols 2..13.
  // Cols 2..13 = Jan..Dec (zero-indexed).
  if (summaryMatrix.length > 0) {
    const labelOf = (s: string | null | undefined) =>
      (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const matches = (s: string | null | undefined, ...needles: string[]) => {
      const t = labelOf(s);
      return needles.every((n) => t.includes(labelOf(n)));
    };

    const findMetricRow = (...needles: string[]): (string | number | Date | null)[] | undefined =>
      summaryMatrix.find((r) => r && matches(asString(r[0]), ...needles));

    const totalApptsMade = findMetricRow('Total Appointments Made');
    const totalApptsKept = findMetricRow('Total Appointments Kept');
    const agedAppts = findMetricRow('Kept Appointments from Aged Leads');
    const boylMade = findMetricRow('Appointment Made BOYL');
    const boylKept = findMetricRow('Appointment Kept BOYL');
    const websiteTraffic = findMetricRow('Website Traffic');
    const allLeads = findMetricRow('All Leads');
    const totalOnlineSales = findMetricRow('Total Online Sales');
    const totalCompanySales = findMetricRow('Total Company Sales');
    const callAnswerRate = findMetricRow('Call Answer Rate');

    // Build monthly_metrics rows for any Summary KPIs we want to track
    const summaryMetrics: Array<{ row: typeof websiteTraffic; key: string }> = [
      { row: websiteTraffic, key: 'website_traffic' },
      { row: allLeads, key: 'all_leads' },
      { row: totalOnlineSales, key: 'total_online_sales' },
      { row: totalCompanySales, key: 'total_company_sales' },
      { row: callAnswerRate, key: 'call_answer_rate' },
    ];
    for (let monthIdx = 1; monthIdx <= 12; monthIdx++) {
      const colIdx = 1 + monthIdx;
      const { start, end } = monthRange(year, monthIdx);
      for (const { row, key } of summaryMetrics) {
        if (!row) continue;
        const raw = row[colIdx];
        if (raw === null || raw === undefined || raw === '') continue;
        // Skip zeros and falsy that aren't legitimate
        const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.-]/g, ''));
        if (!Number.isFinite(num) || num === 0) continue;
        metricRows.push({
          builder_id: ctx.builder_id,
          period_start: start,
          period_end: end,
          metric_name: key,
          value: num,
          upload_id: ctx.upload_id,
        });
      }
    }

    // Per-month aggregate (community_id = NULL = org-level)
    for (let monthIdx = 1; monthIdx <= 12; monthIdx++) {
      const colIdx = 1 + monthIdx; // Jan = col 2
      const made = asInt(totalApptsMade?.[colIdx]);
      const kept = asInt(totalApptsKept?.[colIdx]);
      const aged = asInt(agedAppts?.[colIdx]);
      const bMade = asInt(boylMade?.[colIdx]);
      const bKept = asInt(boylKept?.[colIdx]);
      if (made + kept + aged + bMade + bKept === 0) continue;
      const { start, end } = monthRange(year, monthIdx);
      apptsRows.push({
        builder_id: ctx.builder_id,
        community_id: null,
        period_start: start,
        period_end: end,
        appts_made: made,
        appts_kept: kept,
        aged_lead_appts: aged,
        boyl_appts_made: bMade,
        boyl_appts_kept: bKept,
        upload_id: ctx.upload_id,
      });
    }
  }

  // -------- Inserts --------
  let leadsWritten = 0;
  let apptsWritten = 0;

  if (leadsRows.length > 0) {
    const { error } = await supabase.from('leads').insert(leadsRows);
    if (error) throw new Error(`leads insert failed: ${error.message}`);
    leadsWritten = leadsRows.length;
  }

  if (apptsRows.length > 0) {
    const CHUNK = 200;
    for (let i = 0; i < apptsRows.length; i += CHUNK) {
      const { error } = await supabase
        .from('appointments_monthly')
        .insert(apptsRows.slice(i, i + CHUNK));
      if (error) throw new Error(`appointments_monthly insert failed: ${error.message}`);
    }
    apptsWritten = apptsRows.length;
  }

  let metricsWritten = 0;
  if (metricRows.length > 0) {
    // Upsert via ON CONFLICT (builder_id, period_start, metric_name) — each
    // file re-upload refreshes the metric value for that month.
    const { error } = await supabase
      .from('monthly_metrics')
      .upsert(metricRows, { onConflict: 'builder_id,period_start,metric_name' });
    if (error) throw new Error(`monthly_metrics upsert failed: ${error.message}`);
    metricsWritten = metricRows.length;
  }

  return {
    leads_rows_written: leadsWritten,
    appointments_rows_written: apptsWritten,
    monthly_metrics_rows_written: metricsWritten,
    warnings: ctx.warnings,
  };
}

// ---------- helpers ----------

/** Convert a worksheet to a 2-D array of cell values (or [] if missing). */
function sheetMatrix(sheet?: XLSX.WorkSheet): (string | number | Date | null)[][] {
  if (!sheet || !sheet['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const matrix: (string | number | Date | null)[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: (string | number | Date | null)[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      row.push(cell ? (cell.v as string | number | Date | null) : null);
    }
    matrix.push(row);
  }
  return matrix;
}

/** Find the first row containing `needle` in any cell (case-insensitive). */
function findFirstRowWith(
  matrix: (string | number | Date | null)[][],
  needle: string,
): (string | number | Date | null)[] | undefined {
  const lower = needle.toLowerCase();
  for (const row of matrix) {
    if (!row) continue;
    if (row.some((v) => asString(v)?.toLowerCase() === lower)) return row;
  }
  return undefined;
}

/** Map month index (1-12) → column index for the header row of a monthly grid. */
function buildMonthColumnMap(
  headerRow: (string | number | Date | null)[],
): Map<number, number> {
  const map = new Map<number, number>();
  for (let c = 0; c < headerRow.length; c++) {
    const s = asString(headerRow[c]);
    if (!s) continue;
    const idx = MONTH_INDEX[s.toLowerCase().trim()];
    if (idx) map.set(idx, c);
  }
  return map;
}

function monthRange(year: number, month: number): { start: string; end: string } {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0)); // last day of month
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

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
