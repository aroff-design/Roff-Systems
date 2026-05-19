'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  href: string;
  section?: string;
}

const NAV: NavItem[] = [
  { label: 'Overview', href: '/', section: 'L1' },
  { label: 'Funnel', href: '/funnel', section: 'L2 — Operator' },
  { label: 'Communities', href: '/communities', section: 'L2 — Operator' },
  { label: 'Agents', href: '/agents', section: 'L2 — Operator' },
  { label: 'Pipeline', href: '/pipeline', section: 'L2 — Operator' },
  { label: 'Upload', href: '/upload', section: 'Data' },
  { label: 'QA / Reconcile', href: '/qa', section: 'Data' },
];

export function Sidebar() {
  const pathname = usePathname();

  // Group by section
  const sections = new Map<string, NavItem[]>();
  for (const item of NAV) {
    const sec = item.section ?? '';
    if (!sections.has(sec)) sections.set(sec, []);
    sections.get(sec)!.push(item);
  }

  return (
    <aside className="hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
      <div className="px-6 py-5">
        <Link href="/" className="block">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Creative Cockpit
          </h1>
          <p className="text-xs text-slate-500">Operating Intelligence</p>
        </Link>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-6">
        {Array.from(sections.entries()).map(([section, items]) => (
          <div key={section} className="mb-6">
            {section && (
              <p className="px-3 pb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
                {section}
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href !== '/' && pathname.startsWith(item.href));
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        'block rounded-md px-3 py-1.5 text-sm transition',
                        active
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100',
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
