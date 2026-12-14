import type { ReactNode } from 'react';

export function ScreenHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className="flex items-end justify-between px-5 pb-4 pt-6">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {action}
    </header>
  );
}
