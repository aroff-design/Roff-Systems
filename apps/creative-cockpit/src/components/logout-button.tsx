'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { createClient } from '@/lib/supabase/client';

export function LogoutButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      onClick={() =>
        start(async () => {
          const supabase = createClient();
          await supabase.auth.signOut();
          router.push('/login');
        })
      }
      disabled={pending}
      className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
    >
      {pending ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
