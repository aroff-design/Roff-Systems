import { AppShell } from '@/components/app-shell';

export default function PipelinePage() {
  return (
    <AppShell title="Pipeline">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
        <p className="mt-2 text-sm text-slate-600">
          Coming next: open contingencies, est-close projection, cancel risk.
        </p>
      </div>
    </AppShell>
  );
}
