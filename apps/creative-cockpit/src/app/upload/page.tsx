'use client';

import { useState, useTransition } from 'react';
import {
  getUploadPathPrefix,
  processUploadedFiles,
  type ProcessFileResult,
  type UploadMeta,
} from './actions';
import { createClient } from '@/lib/supabase/client';

const BUCKET = 'cockpit-uploads';

/** Per-file progress state shown to the user. */
interface FileProgress {
  file: File;
  status: 'queued' | 'uploading' | 'parsing' | 'done' | 'error';
  message?: string;
  result?: ProcessFileResult;
}

export default function UploadPage() {
  const [progress, setProgress] = useState<FileProgress[]>([]);
  const [isPending, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState(false);

  function addFiles(picked: FileList | File[]) {
    const list = Array.from(picked).map<FileProgress>((file) => ({
      file,
      status: 'queued',
    }));
    setProgress((prev) => [...prev, ...list]);
  }

  function removeAt(i: number) {
    setProgress((prev) => prev.filter((_, idx) => idx !== i));
  }

  function clearAll() {
    setProgress([]);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
  }

  async function uploadAndProcess() {
    if (progress.length === 0) return;
    const queued = progress.filter((p) => p.status === 'queued');
    if (queued.length === 0) return;

    startTransition(async () => {
      const supabase = createClient();
      let prefix;
      try {
        prefix = await getUploadPathPrefix();
      } catch (e) {
        setProgress((prev) =>
          prev.map((p) =>
            p.status === 'queued'
              ? {
                  ...p,
                  status: 'error',
                  message: e instanceof Error ? e.message : String(e),
                }
              : p,
          ),
        );
        return;
      }

      const successfulUploads: Array<{ idx: number; meta: UploadMeta }> = [];

      // 1. Upload to Storage in parallel
      await Promise.all(
        queued.map(async (item) => {
          const originalIdx = progress.indexOf(item);
          setProgress((prev) =>
            prev.map((p, i) =>
              i === originalIdx ? { ...p, status: 'uploading' } : p,
            ),
          );
          const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const path = `${prefix.builderSlug}/${prefix.dateSegment}/${Date.now()}-${safeName}`;
          const { error } = await supabase.storage
            .from(BUCKET)
            .upload(path, item.file, {
              cacheControl: '3600',
              upsert: false,
              contentType: item.file.type || 'application/octet-stream',
            });
          if (error) {
            setProgress((prev) =>
              prev.map((p, i) =>
                i === originalIdx
                  ? { ...p, status: 'error', message: `Storage: ${error.message}` }
                  : p,
              ),
            );
            return;
          }
          successfulUploads.push({
            idx: originalIdx,
            meta: { filename: item.file.name, storage_path: path, bytes: item.file.size },
          });
          setProgress((prev) =>
            prev.map((p, i) =>
              i === originalIdx ? { ...p, status: 'parsing' } : p,
            ),
          );
        }),
      );

      if (successfulUploads.length === 0) return;

      // 2. Trigger parsing via Server Action (metadata only — tiny payload)
      try {
        const results = await processUploadedFiles(successfulUploads.map((u) => u.meta));
        setProgress((prev) => {
          const next = [...prev];
          successfulUploads.forEach((u, i) => {
            const result = results[i];
            if (next[u.idx] && result) {
              next[u.idx] = {
                ...next[u.idx]!,
                status: result.status === 'failed' ? 'error' : 'done',
                result,
              };
            }
          });
          return next;
        });
      } catch (e) {
        setProgress((prev) =>
          prev.map((p) =>
            p.status === 'parsing'
              ? { ...p, status: 'error', message: e instanceof Error ? e.message : String(e) }
              : p,
          ),
        );
      }
    });
  }

  const queuedCount = progress.filter((p) => p.status === 'queued').length;

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Upload files</h1>
        <p className="mt-2 text-slate-600">
          Drop weekly reports, spreadsheets, decks, PDFs, images — anything
          relevant to operating the business. Cockpit detects file type,
          archives the original, parses what it knows how to, and stores
          everything else for the chat panel to reference later.
        </p>
      </header>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`rounded-lg border-2 border-dashed p-12 text-center transition ${
          dragOver
            ? 'border-slate-900 bg-slate-100'
            : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <p className="text-sm font-medium text-slate-700">
          Drop files here — any format, any number
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Spreadsheets · documents · slides · PDFs · images · text — up to
          500&nbsp;MB each
        </p>
        <input
          id="file-input"
          type="file"
          multiple
          onChange={(e) => e.target.files && addFiles(e.target.files)}
          className="mt-4 block w-full text-sm text-slate-600 file:mr-4 file:rounded-md file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-slate-800"
        />
      </div>

      {progress.length > 0 && (
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-slate-700">
              {progress.length} file{progress.length !== 1 ? 's' : ''} ·{' '}
              {queuedCount} queued
            </h2>
            <button
              type="button"
              onClick={clearAll}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Clear all
            </button>
          </div>

          <ul className="mt-4 space-y-2">
            {progress.map((p, i) => (
              <FileRow
                key={`${p.file.name}-${i}`}
                p={p}
                onRemove={p.status === 'queued' ? () => removeAt(i) : undefined}
              />
            ))}
          </ul>

          <button
            onClick={uploadAndProcess}
            disabled={isPending || queuedCount === 0}
            className="mt-5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {isPending
              ? 'Processing…'
              : queuedCount > 0
                ? `Upload + parse ${queuedCount} file${queuedCount !== 1 ? 's' : ''}`
                : 'Nothing queued'}
          </button>
        </section>
      )}
    </main>
  );
}

function FileRow({
  p,
  onRemove,
}: {
  p: FileProgress;
  onRemove?: () => void;
}) {
  return (
    <li className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">
            {p.file.name}
          </p>
          <p className="text-xs text-slate-500">
            {fmtBytes(p.file.size)}
            {p.result?.source_type && ` · ${p.result.source_type}`}
          </p>
        </div>
        <StatusPill status={p.status} />
        {onRemove && (
          <button
            onClick={onRemove}
            type="button"
            className="text-xs text-slate-400 hover:text-red-600"
          >
            Remove
          </button>
        )}
      </div>
      {p.result?.rows_written &&
        Object.keys(p.result.rows_written).length > 0 && (
          <p className="mt-1 text-xs text-slate-600">
            Wrote:{' '}
            {Object.entries(p.result.rows_written)
              .map(([k, v]) => `${v} ${k}`)
              .join(', ')}
          </p>
        )}
      {p.result?.warnings && p.result.warnings.length > 0 && (
        <details className="mt-1 text-xs text-amber-700">
          <summary className="cursor-pointer">
            {p.result.warnings.length} warning
            {p.result.warnings.length !== 1 ? 's' : ''}
          </summary>
          <ul className="mt-1 list-disc pl-5">
            {p.result.warnings.map((w, j) => (
              <li key={j}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      {(p.message || (p.result?.errors && p.result.errors.length > 0)) && (
        <ul className="mt-1 list-disc pl-5 text-xs text-red-700">
          {p.message && <li>{p.message}</li>}
          {p.result?.errors.map((e, j) => <li key={j}>{e}</li>)}
        </ul>
      )}
    </li>
  );
}

function StatusPill({ status }: { status: FileProgress['status'] }) {
  const map = {
    queued: { label: 'queued', cls: 'bg-slate-100 text-slate-700' },
    uploading: { label: 'uploading', cls: 'bg-blue-100 text-blue-800' },
    parsing: { label: 'parsing', cls: 'bg-amber-100 text-amber-800' },
    done: { label: 'done', cls: 'bg-emerald-100 text-emerald-800' },
    error: { label: 'error', cls: 'bg-red-100 text-red-800' },
  } as const;
  const { label, cls } = map[status];
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>
      {label}
    </span>
  );
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
