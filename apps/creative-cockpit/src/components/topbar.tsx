import { createClient } from '@/lib/supabase/server';
import { LogoutButton } from './logout-button';

export async function Topbar({ title }: { title?: string }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
      <div>
        {title && <h1 className="text-lg font-medium text-slate-900">{title}</h1>}
      </div>
      <div className="flex items-center gap-4 text-sm">
        <span className="text-slate-600">{user?.email ?? ''}</span>
        <LogoutButton />
      </div>
    </header>
  );
}
