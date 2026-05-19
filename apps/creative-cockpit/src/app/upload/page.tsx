export default function UploadPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Upload weekly files</h1>
        <p className="mt-2 text-slate-600">
          Drag-and-drop the week&apos;s source files. Coming online in the next iteration.
        </p>
      </header>

      <div className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
        <p className="text-sm">File upload UI will land here.</p>
        <p className="mt-1 text-xs">Targets: monthly traffic, OSC report, sales log, marketing scorecard, SDS, area CMA, feature CMA.</p>
      </div>
    </main>
  );
}
