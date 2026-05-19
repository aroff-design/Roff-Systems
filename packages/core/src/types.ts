/**
 * Shared types for the Roff Systems core package.
 * Mirrors cockpit.* schema in Supabase.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [k: string]: Json | undefined }
  | Json[];

export type SourceType =
  | 'traffic_monthly'
  | 'osc_report'
  | 'sales_log'
  | 'marketing_scorecard'
  | 'sds_report'
  | 'area_cma'
  | 'feature_cma'
  | 'traffic_daily'
  | 'other';

export interface ParseResult {
  source_type: SourceType;
  upload_id: string;
  status: 'success' | 'partial' | 'failed';
  rows_written: Record<string, number>;
  warnings: ParseWarning[];
  errors: ParseError[];
}

export interface ParseWarning {
  code: string;
  message: string;
  context?: Record<string, unknown>;
}

export interface ParseError {
  code: string;
  message: string;
  context?: Record<string, unknown>;
}

export interface ParserContext {
  builder_id: string;
  upload_id: string;
  /** Loaded once per parse for fast in-memory lookups. */
  communityAliasMap: Map<string, string>; // lowercased alias → community_id
  /** Loaded once per parse for fast in-memory lookups. */
  agentAliasMap: Map<string, string>; // lowercased alias → agent_id
  /** Warnings accumulated during the parse. */
  warnings: ParseWarning[];
}

/**
 * Date range covered by a source file (e.g. "Jan 1 → Jan 31, 2026").
 */
export interface DateRange {
  start: string; // ISO date YYYY-MM-DD
  end: string;
}
