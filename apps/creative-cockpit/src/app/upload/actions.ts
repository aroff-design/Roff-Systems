'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import {
  detectSourceType,
  parseUpload,
  type ParseResult,
  type SourceType,
} from '@roff-systems/core';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';

const BUCKET = 'cockpit-uploads';

export interface UploadMeta {
  filename: string;
  storage_path: string;
  bytes: number;
}

export interface ProcessFileResult {
  filename: string;
  source_type: string;
  status: 'success' | 'partial' | 'failed';
  rows_written?: Record<string, number>;
  errors: string[];
  warnings: string[];
}

/**
 * Server Action: after the browser has uploaded files directly to Supabase
 * Storage, this is called with the list of paths. We create cockpit.uploads
 * rows, dispatch parsers, and return per-file status.
 *
 * Note: file bytes are NOT routed through the Server Action — they live in
 * Storage. This avoids Next.js 1MB Server Action body size limits.
 */
export async function processUploadedFiles(
  files: UploadMeta[],
): Promise<ProcessFileResult[]> {
  if (!files || files.length === 0) return [];

  const supabase = await createClient();

  // Identify current user + their builder access
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: ubRow } = await supabase
    .from('user_builders')
    .select('builder_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  const builderId = (ubRow as { builder_id?: string } | null)?.builder_id;
  if (!builderId) {
    throw new Error('User has no builder mapping');
  }

  const serviceUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY missing — paste it into .env.local');
  }
  const serviceClient = createServiceSupabase(serviceUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'cockpit' },
  });

  const results: ProcessFileResult[] = [];

  for (const file of files) {
    const sourceType: SourceType = detectSourceType(file.filename);

    // 1. Create cockpit.uploads row
    const { data: uploadRow, error: upErr } = await serviceClient
      .from('uploads')
      .insert({
        builder_id: builderId,
        filename: file.filename,
        source_type: sourceType,
        storage_path: file.storage_path,
        bytes: file.bytes,
        uploaded_by: user.id,
        parse_status: 'pending',
      })
      .select('id')
      .single();

    if (upErr || !uploadRow) {
      results.push({
        filename: file.filename,
        source_type: sourceType,
        status: 'failed',
        errors: [`Upload record insert failed: ${upErr?.message ?? 'unknown'}`],
        warnings: [],
      });
      continue;
    }

    // 2. Parse + write facts
    let parseResult: ParseResult;
    try {
      parseResult = await parseUpload({
        supabase: serviceClient,
        builder_id: builderId,
        upload_id: uploadRow.id as string,
        source_type: sourceType,
        filename: file.filename,
        storage_bucket: BUCKET,
        storage_path: file.storage_path,
      });
    } catch (e) {
      parseResult = {
        source_type: sourceType,
        upload_id: uploadRow.id as string,
        status: 'failed',
        rows_written: {},
        warnings: [],
        errors: [{ code: 'unexpected', message: e instanceof Error ? e.message : String(e) }],
      };
    }

    // 3. Update upload row status
    await serviceClient
      .from('uploads')
      .update({
        parsed_at: new Date().toISOString(),
        parse_status: parseResult.status,
        parse_errors: parseResult.errors as unknown as object,
        parser_version: '0.1.0',
      })
      .eq('id', uploadRow.id);

    results.push({
      filename: file.filename,
      source_type: sourceType,
      status: parseResult.status,
      rows_written: parseResult.rows_written,
      errors: parseResult.errors.map((e) => `${e.code}: ${e.message}`),
      warnings: parseResult.warnings.map((w) => `${w.code}: ${w.message}`),
    });
  }

  // Invalidate every dashboard route so freshly-uploaded data is visible
  // immediately. `revalidatePath('/', 'layout')` flushes the whole tree.
  revalidatePath('/', 'layout');
  return results;
}

/**
 * Return the storage path prefix the browser should use for new uploads.
 * Browser-side code can't easily look up the builder slug from RLS-gated
 * queries, so we expose this here.
 */
export async function getUploadPathPrefix(): Promise<{
  builderId: string;
  builderSlug: string;
  dateSegment: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: ubRow } = await supabase
    .from('user_builders')
    .select('builder_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  const builderId = (ubRow as { builder_id?: string } | null)?.builder_id;
  if (!builderId) throw new Error('User has no builder mapping');

  const { data: bRow } = await supabase
    .from('builders')
    .select('slug')
    .eq('id', builderId)
    .maybeSingle();
  const builderSlug = (bRow as { slug?: string } | null)?.slug ?? 'unknown-builder';

  return {
    builderId,
    builderSlug,
    dateSegment: new Date().toISOString().slice(0, 10),
  };
}
