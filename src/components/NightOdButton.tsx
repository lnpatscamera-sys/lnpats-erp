import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Moon } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { myNightOdOptions, nightOdTone, type NightOdTone } from '@/lib/night-od';
import { liberiaDate } from '@/lib/time';
import { Button } from './ui/button';

const TONES: Record<NightOdTone, string> = {
  today: 'bg-duty-today text-duty-today-foreground border-duty-today hover:bg-duty-today/90 hover:text-duty-today-foreground',
  soon: 'bg-duty-soon text-duty-soon-foreground border-duty-soon hover:bg-duty-soon/90 hover:text-duty-soon-foreground',
  far: 'bg-duty-far text-duty-far-foreground hover:bg-duty-far/90 hover:text-duty-far-foreground',
};

/** Night OD shortcut on every dashboard: green on the duty date, orange 7–1 days before, white otherwise. */
export function NightOdButton() {
  const { session } = useAuth();
  const q = useQuery({ ...myNightOdOptions(session?.user.id ?? ''), enabled: !!session });
  const reported = new Set((q.data?.reports ?? []).map(r => r.roster_id));
  const state = nightOdTone((q.data?.duties ?? []).map(d => ({ duty_date: d.duty_date, reported: reported.has(d.id) })), liberiaDate());
  return (
    <Button asChild variant="outline" className={TONES[state.tone]} data-tone={state.tone}>
      <Link to="/night-od"><Moon className="h-4 w-4" />Night OD Report{state.label && <span className="text-xs font-normal">· {state.label}</span>}</Link>
    </Button>
  );
}
