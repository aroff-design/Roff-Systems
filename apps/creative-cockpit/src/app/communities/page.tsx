import { AppShell } from '@/components/app-shell';

export default function CommunitiesPage() {
  return (
    <AppShell title="Communities">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Community Health</h1>
        <p className="mt-2 text-sm text-slate-600">
          Coming next: per-community Traffic → Sale conversion grid, supply months, R/A/G status.
        </p>
      </div>
    </AppShell>
  );
}
