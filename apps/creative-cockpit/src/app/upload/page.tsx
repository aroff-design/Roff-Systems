'use client';

import { useState, useTransition } from 'react';
import { uploadWeeklyFiles, type UploadFileResult } from './actions';

export default function UploadPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<UploadFileResult[] | null>(null);
  const [isPending, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState(false);

  function addFiles(picked: FileList | File[]) {
    const list = Array.from(picked);
    setFiles((prev) => [...prev, ...list]);
  }

  function removeFile(i: number) {
    setFiles((prev) => prev.filter((_, idx) => idx !== i));
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
  }

  function onSubmit() {
    if (files.length === 0) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    startTransition(async () => {
      try {
        const res = await uploadWeeklyFiles(fd);
        setResults(res);
        setFiles([]);
      } catch (e) {
        setResults([
          {
            filename: 'submission',
            source_type: 'other',
            status: 'failed',
            errors: [e instanceof Error ? e.message : String(e)],
            warnings: [],
          },
        ]);
      }
    });
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Upload weekly files</h1>
        <p className="mt-2 text-slate-600">
          Drag and drop this week&apos;s files. Cockpit detects file type from the
          filename, archives the originals, and parses data into the live database.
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
        <p className="text-sm text-slate-700">Drop xlsx or PDF files here</p>
        <p className="mt-1 text-xs text-slate-500">
          Or click below to pick from finder
        </p>
        <input
          type="file"
          multiple
          accept=".xlsx,.xls,.pdf,.csv"
          onChange={(e) => e.target.files && addFiles(e.target.files)}
          className="mt-4 block w-full text-sm text-slate-600 file:mr-4 file:rounded-md file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-slate-800"
        />
      </div>

      {files.length > 0 && (
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-medium text-slate-700">
            {files.length} file{files.length !== 1 ? 's' : ''} ready
          </h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {files.map((f, i) => (
              <li key={i} className="flex items-center justify-between py-2 text-sm">
                <span className="truncate">{f.name}</span>
                <button
                  onClick={() => removeFile(i)}
                  className="ml-3 text-xs text-slate-500 hover:text-red-600"
                  type="button"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            onClick={onSubmit}
            disabled={isPending}
            className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {isPending ? 'Processing…' : 'Upload + parse'}
          </button>
        </section>
      )}

      {results && (
        <section className="mt-6 space-y-3">
          <h2 className="text-sm font-medium text-slate-700">Results</h2>
          {results.map((r, i) => (
            <div
              key={i}
              className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{r.filename}</p>
                  <p className="text-xs text-slate-500">type: {r.source_type}</p>
                </div>
                <StatusPill status={r.status} />
              </div>
              {r.rows_written && Object.keys(r.rows_written).length > 0 && (
                <p className="mt-2 text-xs text-slate-600">
                  Wrote:{' '}
                  {Object.entries(r.rows_written)
                    .map(([k, v]) => `${v} ${k}`)
                    .join(', ')}
                </p>
              )}
              {r.warnings.length > 0 && (
                <details className="mt-2 text-xs text-amber-700">
                  <summary className="cursor-pointer">
                    {r.warnings.length} warning{r.warnings.length !== 1 ? 's' : ''}
                  </summary>
                  <ul className="mt-1 list-disc pl-5">
                    {r.warnings.map((w, j) => (
                      <li key={j}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              {r.errors.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-red-700">
                  {r.errors.map((e, j) => (
                    <li key={j}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

function StatusPill({ status }: { status: 'success' | 'partial' | 'failed' }) {
  const styles =
    status === 'success'
      ? 'bg-emerald-100 text-emerald-800'
      : status === 'partial'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-red-100 text-red-800';
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${styles}`}>
      {status}
    </span>
  );
}
