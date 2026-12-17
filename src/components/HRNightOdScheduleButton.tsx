import { Link } from '@tanstack/react-router';
import { CalendarDays } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { NIGHT_OD_ROSTER_ROLES } from '@/lib/night-od';
import { Button } from './ui/button';

export function HRNightOdScheduleButton() {
  const { hasAny } = useAuth();
  if (!hasAny([...NIGHT_OD_ROSTER_ROLES])) return null;
  return (
    <Button asChild variant="outline">
      <Link to="/night-od" hash="night-od-roster">
        <CalendarDays className="h-4 w-4" />Night OD Schedule &amp; Review
      </Link>
    </Button>
  );
}