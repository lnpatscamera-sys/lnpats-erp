import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { liberiaDateTime } from '@/lib/time';
import { averageHours, formatHours, hoursBetween, isOpenTicket, ticketsOptions } from '@/lib/ict-tickets';
import { TicketStatusBadge } from './TicketDetail';
import { Button } from './ui/button';

/** Dashboard summary of the tickets the signed-in person submitted. */
export function MyTicketsWidget() {
  const { session } = useAuth();
  const q = useQuery(ticketsOptions);
  const mine = (q.data?.tickets ?? []).filter(t => t.created_by === session?.user.id);
  const stats: [string, string | number][] = [
    ['Total submitted', mine.length], ['Open', mine.filter(t => isOpenTicket(t.status)).length], ['In progress', mine.filter(t => t.status === 'In Progress').length],
    ['Resolved', mine.filter(t => t.status === 'Resolved').length], ['Closed', mine.filter(t => t.status === 'Closed').length],
    ['Average response time', formatHours(averageHours(mine.map(t => hoursBetween(t.created_at, t.first_response_at))))],
  ];
  const recent = [...mine].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5);
  return (
    <section className="py-6" aria-labelledby="my-ict-requests">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 id="my-ict-requests" className="font-semibold">My ICT Requests</h2><Button asChild size="sm" variant="outline"><Link to="/my-ict-tickets">Open My ICT Tickets</Link></Button></div>
      {q.error ? <p role="alert" className="text-sm text-destructive">ICT requests could not be loaded.</p> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 border-y py-4">{stats.map(([l, v]) => <div key={l} className="min-w-0"><p className="text-xs text-muted-foreground">{l}</p><strong className="text-xl">{v}</strong></div>)}</div>
          <h3 className="text-sm font-medium mt-4 mb-1">Recent ICT activities</h3>
          {!recent.length && <p className="text-sm text-muted-foreground">No ICT tickets yet.</p>}
          {recent.map(t => <Link key={t.id} to="/my-ict-tickets" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-2 hover:bg-muted/40"><span className="min-w-0 truncate text-sm"><strong>{t.ticket_number}</strong> · {t.subject}<span className="block text-xs text-muted-foreground">{liberiaDateTime(t.updated_at)}{t.assigned_name ? ` · ${t.assigned_name}` : ''}</span></span><TicketStatusBadge value={t.status} /></Link>)}
        </>
      )}
    </section>
  );
}
