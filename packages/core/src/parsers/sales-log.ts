/**
 * Parser: sales log xlsx
 *
 * Source file structure (verified from "Sales log - ytd 5.18.2026.xlsx"):
 *   - Monthly tabs: January, February, March, April, May, June, July,
 *     August, September, October, November, December (current year),
 *     plus prior year tabs ("June 2025", "2025 Totals") — skip those.
 *   - Each monthly tab has columns: Sale#, Sale or Cancel?, Sales Specialist,
 *     Buyer Name, Community, Job Number, Address, TBB / QMI,
 *     Con / Non Con \n Type of Cont., Floorplan, Elevation, Price,
 *     Date of PA, Co-Op Agent, Lender, Est Close Date, Marketing Effort, OSC?
 *   - "Contingencies" sheet: open contingent deals (same columns plus
 *     Contingency type, PA date, Est Close date).
 *
 * Writes to:
 *   - cockpit.sales (each PA row)
 *   - cockpit.contingencies (each open contingent deal)
 *   - cockpit.plans (auto-upserts new floor plan names)
 */

import * as XLSX from 'xlsx';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ParserContext, ParseWarning } from '../types';
import { resolveAlias } from '../normalize/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

interface SalesLogResult {
  sales_rows_written: number;
  contingencies_rows_written: number;
  plans_upserted: number;
  warnings: ParseWarning[];
}

/** Tabs that hold current-year sales rows. Anything else is skipped. */
const CURRENT_YEAR_MONTH_TABS = new Set([
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]);

export async function parseSalesLog(
  buffer: ArrayBuffer | Buffer,
  ctx: ParserContext,
  supabase: AnyClient,
): Promise<SalesLogResult> {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  // ---------- 0. Idempotency: this is a YTD file, replaces all prior sales ----------
  // Delete all existing sales + contingencies for this builder. The current
  // file is the new source of truth for everything sales-related YTD.
  const { error: contDelErr } = await supabase
    .from('contingencies')
    .delete()
    .eq('builder_id', ctx.builder_id);
  if (contDelErr)
    throw new Error(`contingencies delete (idempotency) failed: ${contDelErr.message}`);
  const { error: salesDelErr } = await supabase
    .from('sales')
    .delete()
    .eq('builder_id', ctx.builder_id);
  if (salesDelErr)
    throw new Error(`sales delete (idempotency) failed: ${salesDelErr.message}`);

  // ---------- 1. Upsert plans we discover ----------
  // First pass: collect distinct floorplan names from all monthly tabs.
  const planNames = new Set<string>();
  for (const sheetName of workbook.SheetNames) {
    if (!CURRENT_YEAR_MONTH_TABS.has(sheetName.toLowerCase().trim())) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
    for (const row of rows) {
      const plan = asString(pick(row, 'Floorplan'));
      if (plan) planNames.add(plan);
    }
  }

  const planIdByName = new Map<string, string>();
  if (planNames.size > 0) {
    // Get existing plans for this builder
    const { data: existing } = await supabase
      .from('plans')
      .select('id, name')
      .eq('builder_id', ctx.builder_id);
    for (const p of (existing ?? []) as Array<{ id: string; name: string }>) {
      planIdByName.set(p.name.toLowerCase().trim(), p.id);
    }

    // Upsert new plans
    const toInsert: Array<Record<string, unknown>> = [];
    for (const name of planNames) {
      if (!planIdByName.has(name.toLowerCase().trim())) {
        toInsert.push({ builder_id: ctx.builder_id, name });
      }
    }
    if (toInsert.length > 0) {
      const { data: inserted, error } = await supabase
        .from('plans')
        .insert(toInsert)
        .select('id, name');
      if (error) throw new Error(`plans insert failed: ${error.message}`);
      for (const p of (inserted ?? []) as Array<{ id: string; name: string }>) {
        planIdByName.set(p.name.toLowerCase().trim(), p.id);
      }
    }
  }
  const plansUpserted = planIdByName.size;

  // ---------- 2. Parse sales from monthly tabs ----------
  const salesRows: Array<Record<string, unknown>> = [];

  for (const sheetName of workbook.SheetNames) {
    if (!CURRENT_YEAR_MONTH_TABS.has(sheetName.toLowerCase().trim())) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
    for (const row of rows) {
      const saleNum = pick(row, 'Sale#', 'Sale #', 'Sale  #', 'Sale #');
      if (saleNum === null || saleNum === undefined || asString(saleNum) === null) continue;

      const saleOrCancel = asString(pick(row, 'Sale or Cancel?', 'Sale or Cancel'));
      const rawAgent = asString(pick(row, 'Sales Specialist', 'Sales Agent'));
      const buyer = asString(pick(row, 'Buyer Name', 'Buyer Name(s)'));
      const rawCommunity = asString(pick(row, 'Community'));
      const jobNumber = asString(pick(row, 'Job Number', 'Job #'));
      const address = asString(pick(row, 'Address', 'Address '));
      const tbbQmi = asString(pick(row, 'TBB / QMI', 'TBB/QMI', 'TBB / QMI '));
      const contType = asString(pick(row, 'Con / Non Con\nType of Cont.', 'Con / Non Con Type of Cont.', 'Contingency'));
      const plan = asString(pick(row, 'Floorplan'));
      const elevation = asString(pick(row, 'Elevation'));
      const price = asNumber(pick(row, 'Price'));
      const paDate = toIsoDate(pick(row, 'Date of PA', 'PA Date'));
      const coopAgent = asString(pick(row, 'Co-Op\nAgent', 'Co-Op Agent', 'Coop Agent'));
      const lender = asString(pick(row, 'Lender'));
      const estClose = toIsoDate(pick(row, 'Est Close Date'));
      const marketing = asString(pick(row, 'Marketing Effort'));
      const oscRaw = asString(pick(row, 'OSC?', 'OSC'));

      // Skip blank rows
      if (!buyer && !rawAgent && !price && !paDate) continue;

      const agentId = rawAgent ? resolveAlias(ctx.agentAliasMap, rawAgent) : undefined;
      const communityId = rawCommunity ? resolveAlias(ctx.communityAliasMap, rawCommunity) : undefined;

      if (rawAgent && !agentId && rawAgent.toLowerCase() !== 'team') {
        ctx.warnings.push({
          code: 'unresolved_agent',
          message: `Sales log agent not in alias map: "${rawAgent}" (${sheetName})`,
        });
      }
      if (rawCommunity && !communityId) {
        ctx.warnings.push({
          code: 'unresolved_community',
          message: `Sales log community not in alias map: "${rawCommunity}" (${sheetName})`,
        });
      }

      const planId = plan ? planIdByName.get(plan.toLowerCase().trim()) : undefined;

      salesRows.push({
        builder_id: ctx.builder_id,
        agent_id: agentId ?? null,
        community_id: communityId ?? null,
        plan_id: planId ?? null,
        buyer_name: buyer,
        job_number: jobNumber,
        address,
        build_type: normalizeBuildType(tbbQmi, buyer),
        contingency_type: contType,
        elevation,
        price,
        pa_date: paDate,
        est_close_date: estClose,
        co_op_agent: coopAgent,
        lender,
        marketing_effort: marketing,
        used_osc: toBool(oscRaw),
        is_cancel: saleOrCancel?.toLowerCase().includes('cancel') ?? false,
        upload_id: ctx.upload_id,
      });
    }
  }

  // Insert sales in chunks
  let salesWritten = 0;
  if (salesRows.length > 0) {
    const CHUNK = 200;
    for (let i = 0; i < salesRows.length; i += CHUNK) {
      const { error } = await supabase.from('sales').insert(salesRows.slice(i, i + CHUNK));
      if (error) throw new Error(`sales insert failed: ${error.message}`);
    }
    salesWritten = salesRows.length;
  }

  // ---------- 3. Parse Contingencies sheet ----------
  //
  // Sheet structure quirk: row 0 has a summary count cell ("Contingent - HTS"
  // and a number) in the last two columns. Real headers are in row 1 starting
  // from column 1 (col 0 is blank). Data rows start at row 3. Some rows are
  // sub-summaries embedded between data rows. We use a matrix scan + locate
  // the header row by looking for "Sales Agent" or "Buyer Name(s)".
  let contingenciesWritten = 0;
  const contSheet = workbook.Sheets['Contingencies'];
  if (contSheet) {
    const matrix = sheetMatrix(contSheet);
    // Find header row
    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(matrix.length, 5); r++) {
      const row = matrix[r];
      if (!row) continue;
      const hasSalesAgent = row.some(
        (v) => asString(v)?.toLowerCase() === 'sales agent',
      );
      const hasBuyer = row.some(
        (v) => asString(v)?.toLowerCase()?.includes('buyer name'),
      );
      if (hasSalesAgent && hasBuyer) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx >= 0) {
      const headerRow = matrix[headerRowIdx]!;
      // Build column index by header name
      const colByLabel = new Map<string, number>();
      headerRow.forEach((v, idx) => {
        const s = asString(v);
        if (s) colByLabel.set(s.toLowerCase().trim(), idx);
      });
      const colOf = (...labels: string[]): number | undefined => {
        for (const l of labels) {
          const v = colByLabel.get(l.toLowerCase().trim());
          if (v !== undefined) return v;
        }
        return undefined;
      };

      const cAgent = colOf('sales agent', 'sales specialist');
      const cBuyer = colOf('buyer name(s)', 'buyer name');
      const cCommunity = colOf('community');
      const cAddress = colOf('address');
      const cType = colOf('contingency', 'con / non con type of cont.', 'con/non con');
      const cPaDate = colOf('pa date', 'date of pa');
      const cEstClose = colOf('est close date');

      const contRows: Array<Record<string, unknown>> = [];
      for (let r = headerRowIdx + 1; r < matrix.length; r++) {
        const row = matrix[r];
        if (!row) continue;
        const rawAgent = cAgent !== undefined ? asString(row[cAgent]) : null;
        const buyer = cBuyer !== undefined ? asString(row[cBuyer]) : null;
        const rawCommunity = cCommunity !== undefined ? asString(row[cCommunity]) : null;
        const contType = cType !== undefined ? asString(row[cType]) : null;
        const paDate = cPaDate !== undefined ? toIsoDate(row[cPaDate]) : null;
        const estClose = cEstClose !== undefined ? toIsoDate(row[cEstClose]) : null;
        const address = cAddress !== undefined ? asString(row[cAddress]) : null;

        // Skip blank/summary rows
        if (!rawAgent && !buyer && !paDate) continue;
        // Skip rows that only contain summary labels like "Contingent - HTS"
        if (!buyer && !rawAgent) continue;

        const agentId = rawAgent ? resolveAlias(ctx.agentAliasMap, rawAgent) : undefined;
        const communityId = rawCommunity
          ? resolveAlias(ctx.communityAliasMap, rawCommunity)
          : undefined;

        if (rawAgent && !agentId) {
          ctx.warnings.push({
            code: 'unresolved_agent',
            message: `Contingency agent not in alias map: "${rawAgent}"`,
          });
        }
        if (rawCommunity && !communityId) {
          ctx.warnings.push({
            code: 'unresolved_community',
            message: `Contingency community not in alias map: "${rawCommunity}"`,
          });
        }

        contRows.push({
          builder_id: ctx.builder_id,
          agent_id: agentId ?? null,
          community_id: communityId ?? null,
          contingency_type: contType,
          pa_date: paDate,
          est_close_date: estClose,
          status: 'open',
          upload_id: ctx.upload_id,
          // Store the address + buyer in metadata for now (could promote to
          // dedicated columns later if needed)
        });
        // Address-aware dedup intentionally deferred — re-uploads currently
        // append. Idempotency is a follow-up PR.
        void address;
      }

      if (contRows.length > 0) {
        const { error } = await supabase.from('contingencies').insert(contRows);
        if (error) throw new Error(`contingencies insert failed: ${error.message}`);
        contingenciesWritten = contRows.length;
      }
    } else {
      ctx.warnings.push({
        code: 'contingencies_header_not_found',
        message: 'Could not locate header row in Contingencies sheet',
      });
    }
  }

  return {
    sales_rows_written: salesWritten,
    contingencies_rows_written: contingenciesWritten,
    plans_upserted: plansUpserted,
    warnings: ctx.warnings,
  };
}

// ---- Helpers ----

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

function pick(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    if (k in row && row[k] !== null && row[k] !== undefined && row[k] !== '') return row[k];
  }
  // Try case-insensitive trimmed match
  const lowered = Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k.toLowerCase().trim().replace(/\s+/g, ' '), v]),
  );
  for (const k of keys) {
    const norm = k.toLowerCase().trim().replace(/\s+/g, ' ');
    if (lowered[norm] !== null && lowered[norm] !== undefined && lowered[norm] !== '') {
      return lowered[norm];
    }
  }
  return null;
}

function asString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length === 0 ? null : s;
}

function asNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function toBool(v: string | null): boolean | null {
  if (!v) return null;
  const s = v.toLowerCase().trim();
  if (s === 'yes' || s === 'y' || s === 'true' || s === '1') return true;
  if (s === 'no' || s === 'n' || s === 'false' || s === '0') return false;
  return null;
}

function normalizeBuildType(raw: string | null, buyer: string | null): 'TBB' | 'QMI' | 'NBF' | null {
  if (buyer && buyer.toLowerCase().includes('nbf')) return 'NBF';
  if (!raw) return null;
  const s = raw.toUpperCase().replace(/[^A-Z]/g, '');
  if (s.includes('QMI')) return 'QMI';
  if (s.includes('TBB')) return 'TBB';
  if (s.includes('NBF')) return 'NBF';
  return null;
}

function toIsoDate(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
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
