import type { SupabaseClient } from '@supabase/supabase-js';
import type { ParseResult, ParserContext, SourceType } from '../types';
import { loadAgentAliasMap, loadCommunityAliasMap } from '../normalize/index';
import { parseTrafficMonthly } from './traffic-monthly';
import { parseSalesLog } from './sales-log';
import { parseOscReport } from './osc-report';

export { detectSourceType } from './detect';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

/**
 * Entry point: given a Supabase Storage path + a known upload row, run the
 * matching parser and write facts to the cockpit schema. Caller is
 * responsible for updating cockpit.uploads.parse_status after this resolves
 * (or catches an error).
 */
export async function parseUpload(args: {
  supabase: AnyClient;
  builder_id: string;
  upload_id: string;
  source_type: SourceType;
  filename: string;
  storage_bucket: string;
  storage_path: string;
}): Promise<ParseResult> {
  const { supabase, builder_id, upload_id, source_type, filename, storage_bucket, storage_path } =
    args;

  const result: ParseResult = {
    source_type,
    upload_id,
    status: 'failed',
    rows_written: {},
    warnings: [],
    errors: [],
  };

  try {
    // Download the file from Supabase Storage
    const { data: blob, error: dlErr } = await supabase.storage
      .from(storage_bucket)
      .download(storage_path);
    if (dlErr || !blob) {
      result.errors.push({
        code: 'download_failed',
        message: dlErr?.message ?? 'Storage returned no data',
      });
      return result;
    }
    const buffer = await blob.arrayBuffer();

    // Load name normalization maps once
    const [communityAliasMap, agentAliasMap] = await Promise.all([
      loadCommunityAliasMap(supabase, builder_id),
      loadAgentAliasMap(supabase, builder_id),
    ]);

    const ctx: ParserContext = {
      builder_id,
      upload_id,
      communityAliasMap,
      agentAliasMap,
      warnings: [],
    };

    // Dispatch
    switch (source_type) {
      case 'traffic_monthly': {
        const r = await parseTrafficMonthly(buffer, ctx, supabase);
        result.rows_written = {
          traffic_monthly: r.monthly_rows_written,
          traffic_daily: r.daily_rows_written,
        };
        result.warnings = r.warnings;
        result.status = r.monthly_rows_written + r.daily_rows_written > 0 ? 'success' : 'partial';
        break;
      }
      case 'sales_log': {
        const r = await parseSalesLog(buffer, ctx, supabase);
        result.rows_written = {
          sales: r.sales_rows_written,
          contingencies: r.contingencies_rows_written,
          plans: r.plans_upserted,
        };
        result.warnings = r.warnings;
        result.status = r.sales_rows_written > 0 ? 'success' : 'partial';
        break;
      }
      case 'osc_report': {
        const r = await parseOscReport(buffer, ctx, supabase);
        result.rows_written = {
          leads: r.leads_rows_written,
          appointments_monthly: r.appointments_rows_written,
          monthly_metrics: r.monthly_metrics_rows_written,
        };
        result.warnings = r.warnings;
        result.status =
          r.leads_rows_written + r.appointments_rows_written + r.monthly_metrics_rows_written > 0
            ? 'success'
            : 'partial';
        break;
      }
      case 'marketing_scorecard':
      case 'sds_report':
      case 'area_cma':
      case 'feature_cma':
      case 'traffic_daily':
      case 'other':
        result.errors.push({
          code: 'parser_not_implemented',
          message: `Parser for source_type='${source_type}' (filename='${filename}') not yet implemented`,
        });
        result.status = 'partial';
        break;
    }
  } catch (e) {
    result.errors.push({
      code: 'parser_threw',
      message: e instanceof Error ? e.message : String(e),
    });
    result.status = 'failed';
  }

  return result;
}
