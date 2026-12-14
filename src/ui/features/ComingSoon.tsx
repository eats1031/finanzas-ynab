import { Card } from '../components/ui';
import { ScreenHeader } from '../layout/ScreenHeader';

export function ComingSoon({ title, phase, items }: { title: string; phase: number; items: string[] }) {
  return (
    <>
      <ScreenHeader title={title} />
      <div className="px-5">
        <Card className="space-y-2">
          <p className="text-sm font-semibold text-sky-700 dark:text-sky-300">Llega en la Fase {phase}</p>
          <ul className="list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
            {items.map((i) => <li key={i}>{i}</li>)}
          </ul>
        </Card>
      </div>
    </>
  );
}
