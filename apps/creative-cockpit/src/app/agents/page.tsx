import { AppShell } from '@/components/app-shell';

export default function AgentsPage() {
  return (
    <AppShell title="Agents">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Agent Health</h1>
        <p className="mt-2 text-sm text-slate-600">
          Coming next: per-agent Traffic → Sale conversion, tier classification, coaching prompts.
        </p>
      </div>
    </AppShell>
  );
}
