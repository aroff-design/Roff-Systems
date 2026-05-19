'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { detectSourceType, parseUpload, type ParseResult } from '@roff-systems/core';
import { createClient as createServiceSupabase } from '@supabase/supabase-js';

const BUCKET = 'cockpit-uploads';

export interface UploadFileResult {
  filename: string;
  source_type: string;
  status: 'success' | 'partial' | 'failed';
  rows_written?: Record<string, number>;
  errors: string[];
  warnings: string[];
}

/**
 * Server Action: upload weekly files, archive to Storage, parse, write facts.
 * Synchronous (awaits parse) — async queue is a future iteration.
 */
export async function uploadWeeklyFiles(formData: FormData): Promise<UploadFileResult[]> {
  const supabase = await createClient();

  // Identify current user + their builder access
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  // Pick the first builder this user is mapped to (Creative for now)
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
  const { data: bRow } = await supabase
    .from('builders')
    .select('slug')
    .eq('id', builderId)
    .maybeSingle();
  const builderSlug = (bRow as { slug?: string } | null)?.slug ?? 'unknown-builder';

  // Service-role client for cockpit fact-table writes (bypasses RLS)
  const serviceUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY missing — paste it into .env.local');
  }
  const serviceClient = createServiceSupabase(serviceUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'cockpit' },
  });

  const files = formData.getAll('files').filter((f): f is File => f instanceof File);
  const results: UploadFileResult[] = [];

  for (const file of files) {
    const sourceType = detectSourceType(file.name);
    const date = new Date().toISOString().slice(0, 10);
    const storagePath = `${builderSlug}/${date}/${Date.now()}-${file.name}`;

    const fileBytes = new Uint8Array(await file.arrayBuffer());

    // 1. Archive original to Storage (use service client to bypass any RLS surprises)
    const { error: storageErr } = await serviceClient.storage
      .from(BUCKET)
      .upload(storagePath, fileBytes, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });
    if (storageErr) {
      results.push({
        filename: file.name,
        source_type: sourceType,
        status: 'failed',
        errors: [`Storage upload failed: ${storageErr.message}`],
        warnings: [],
      });
      continue;
    }

    // 2. Create cockpit.uploads row
    const { data: uploadRow, error: upErr } = await serviceClient
      .from('uploads')
      .insert({
        builder_id: builderId,
        filename: file.name,
        source_type: sourceType,
        storage_path: storagePath,
        bytes: file.size,
        uploaded_by: user.id,
        parse_status: 'pending',
      })
      .select('id')
      .single();

    if (upErr || !uploadRow) {
      results.push({
        filename: file.name,
        source_type: sourceType,
        status: 'failed',
        errors: [`Upload record insert failed: ${upErr?.message ?? 'unknown'}`],
        warnings: [],
      });
      continue;
    }

    // 3. Parse + write facts (synchronous)
    let parseResult: ParseResult;
    try {
      parseResult = await parseUpload({
        supabase: serviceClient,
        builder_id: builderId,
        upload_id: uploadRow.id as string,
        source_type: sourceType,
        filename: file.name,
        storage_bucket: BUCKET,
        storage_path: storagePath,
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

    // 4. Update upload row status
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
      filename: file.name,
      source_type: sourceType,
      status: parseResult.status,
      rows_written: parseResult.rows_written,
      errors: parseResult.errors.map((e) => `${e.code}: ${e.message}`),
      warnings: parseResult.warnings.map((w) => `${w.code}: ${w.message}`),
    });
  }

  revalidatePath('/');
  revalidatePath('/upload');
  return results;
}
