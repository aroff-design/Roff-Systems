/**
 * TypeScript types for the cockpit schema.
 *
 * The Supabase auto-generator only emits the `public` schema. Cockpit types
 * are maintained here, mirroring the migrations in supabase/migrations/.
 *
 * When schema changes, update this file alongside the migration.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [k: string]: Json | undefined }
  | Json[];

export type ViewLevel = 'exec' | 'vp' | 'operator' | 'viewer';
export type UserRole = 'admin' | 'vp' | 'director' | 'manager' | 'viewer';
export type AgentTier = 'tier_1' | 'tier_2' | 'rebuilding' | 'code_red';
export type BuildType = 'TBB' | 'QMI' | 'NBF';
export type ContingencyStatus = 'open' | 'cleared' | 'cancelled';
export type ParseStatus = 'pending' | 'success' | 'partial' | 'failed';
export type WeekStatus = 'pending' | 'processing' | 'complete' | 'error';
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

export interface Builder {
  id: string;
  slug: string;
  name: string;
  active: boolean;
  created_at: string;
  metadata: Json;
}

export interface CockpitUser {
  id: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  created_at: string;
}

export interface UserBuilder {
  user_id: string;
  builder_id: string;
  view_level: ViewLevel;
}

export interface Community {
  id: string;
  builder_id: string;
  canonical_name: string;
  market: string | null;
  state: string | null;
  product_type: string | null;
  active: boolean;
  metadata: Json;
}

export interface Agent {
  id: string;
  builder_id: string;
  canonical_name: string;
  email: string | null;
  tier: AgentTier | null;
  primary_community_id: string | null;
  active: boolean;
  metadata: Json;
}

export interface Plan {
  id: string;
  builder_id: string;
  name: string;
  series: string | null;
  metadata: Json;
}

export interface Week {
  id: string;
  builder_id: string;
  week_start: string;
  week_end: string;
  files_uploaded_count: number;
  status: WeekStatus;
  processed_at: string | null;
}

export interface Upload {
  id: string;
  builder_id: string;
  week_id: string | null;
  filename: string;
  source_type: SourceType;
  storage_path: string;
  file_hash: string | null;
  bytes: number | null;
  uploaded_by: string | null;
  uploaded_at: string;
  parsed_at: string | null;
  parser_version: string | null;
  parse_status: ParseStatus;
  parse_errors: Json;
}

export interface TrafficMonthly {
  id: string;
  builder_id: string;
  community_id: string | null;
  agent_id: string | null;
  period_start: string;
  period_end: string;
  registered: number;
  unregistered: number;
  b_backs: number;
  self_scheduled_appts: number;
  osc_appts: number;
  mls_showings: number;
  nter_now_tours: number;
  total_traffic: number;
  price_outs: number;
  samis: number;
  upload_id: string | null;
  created_at: string;
}

export interface Sale {
  id: string;
  builder_id: string;
  agent_id: string | null;
  community_id: string | null;
  plan_id: string | null;
  buyer_name: string | null;
  job_number: string | null;
  address: string | null;
  build_type: BuildType | null;
  contingency_type: string | null;
  elevation: string | null;
  price: number | null;
  pa_date: string | null;
  est_close_date: string | null;
  co_op_agent: string | null;
  lender: string | null;
  marketing_effort: string | null;
  used_osc: boolean | null;
  is_cancel: boolean;
  cancel_reason: string | null;
  upload_id: string | null;
  created_at: string;
}

export interface Contingency {
  id: string;
  builder_id: string;
  sale_id: string | null;
  agent_id: string | null;
  community_id: string | null;
  contingency_type: string | null;
  pa_date: string | null;
  est_close_date: string | null;
  status: ContingencyStatus;
  upload_id: string | null;
  created_at: string;
}

export interface Goal {
  id: string;
  builder_id: string;
  community_id: string | null;
  period: string;
  year: number;
  metric: string;
  value: number;
  created_at: string;
}

/**
 * Minimal Database shape for typed Supabase client calls against the
 * cockpit schema. We type the subset we read from in the UI; full coverage
 * can be expanded as needed.
 */
export interface Database {
  cockpit: {
    Tables: {
      builders: { Row: Builder; Insert: Partial<Builder>; Update: Partial<Builder> };
      users: { Row: CockpitUser; Insert: Partial<CockpitUser>; Update: Partial<CockpitUser> };
      user_builders: { Row: UserBuilder; Insert: UserBuilder; Update: Partial<UserBuilder> };
      communities: { Row: Community; Insert: Partial<Community>; Update: Partial<Community> };
      agents: { Row: Agent; Insert: Partial<Agent>; Update: Partial<Agent> };
      plans: { Row: Plan; Insert: Partial<Plan>; Update: Partial<Plan> };
      weeks: { Row: Week; Insert: Partial<Week>; Update: Partial<Week> };
      uploads: { Row: Upload; Insert: Partial<Upload>; Update: Partial<Upload> };
      traffic_monthly: { Row: TrafficMonthly; Insert: Partial<TrafficMonthly>; Update: Partial<TrafficMonthly> };
      sales: { Row: Sale; Insert: Partial<Sale>; Update: Partial<Sale> };
      contingencies: { Row: Contingency; Insert: Partial<Contingency>; Update: Partial<Contingency> };
      goals: { Row: Goal; Insert: Partial<Goal>; Update: Partial<Goal> };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
