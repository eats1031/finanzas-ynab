import type { ReactNode } from 'react';

/** Título grande estilo iOS; la acción (ej. selector de mes) va debajo para no desbordar en pantallas angostas. */
export function ScreenHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className="space-y-2 px-5 pb-4 pt-6">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {action && <div className="-ml-2 flex">{action}</div>}
    </header>
  );
}
