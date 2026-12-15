import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { liberiaDateOnly, liberiaDateTime } from '@/lib/time';
import { sendTicketEmail } from '@/lib/ict-tickets.functions';
import { SERVICE_CATEGORIES, TICKET_FILTERS, TICKET_PRIORITIES, ticketAction, ticketGroup, ticketsOptions, uploadTicketFiles, type TicketFilter } from '@/lib/ict-tickets';
import { ReportActions } from './Phase2Shared';
import { StatusBadge } from './AppShell';
import { TicketDetail, TicketStatusBadge } from './TicketDetail';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';

const SELECT = 'h-9 w-full border rounded-md px-2 bg-background text-sm';

function NewTicket({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const email = useServerFn(sendTicketEmail);
  const [group, setGroup] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: async (v: Record<string, string>) => {
      if (!session) throw new Error('Sign in required');
      const attachments = await uploadTicketFiles(session.user.id, Array.from(fileRef.current?.files ?? []));
      return ticketAction(null, 'create', { ...v, attachments });
    },
    onSuccess: async (r) => {
      toast.success('Ticket submitted');
      if (r.event_id) void email({ data: { id: r.event_id, kind: 'update' } }).catch(() => undefined);
      await Promise.all(['ict-tickets', 'ict', 'notifications', 'personal'].map(k => qc.invalidateQueries({ queryKey: [k] })));
      onCreated(r.ticket_id);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Submit ICT ticket</DialogTitle><DialogDescription>Describe the ICT problem or service you need.</DialogDescription></DialogHeader>
        <form className="grid sm:grid-cols-2 gap-3" onSubmit={e => { e.preventDefault(); save.mutate(Object.fromEntries(Array.from(new FormData(e.currentTarget).entries()).filter(([, v]) => typeof v === 'string')) as Record<string, string>); }}>
          <div className="sm:col-span-2"><Label htmlFor="subject">Subject</Label><Input id="subject" name="subject" required maxLength={150} /></div>
          <div><Label htmlFor="service_group">ICT service</Label><select id="service_group" name="service_group" required className={SELECT} value={group} onChange={e => setGroup(e.target.value)}><option value="">Select…</option>{Object.keys(SERVICE_CATEGORIES).map(g => <option key={g}>{g}</option>)}</select></div>
          <div><Label htmlFor="category">Category</Label><select id="category" name="category" required className={SELECT} disabled={!group} defaultValue=""><option value="">Select…</option>{(SERVICE_CATEGORIES[group] ?? []).map(c => <option key={c}>{c}</option>)}</select></div>
          <div><Label htmlFor="priority">Priority</Label><select id="priority" name="priority" required className={SELECT} defaultValue="Medium">{TICKET_PRIORITIES.map(p => <option key={p}>{p}</option>)}</select></div>
          <div><Label htmlFor="phone">Phone number</Label><Input id="phone" name="phone" type="tel" /></div>
          <div className="sm:col-span-2"><Label htmlFor="description">Description</Label><Textarea id="description" name="description" required rows={5} /></div>
          <div className="sm:col-span-2"><Label htmlFor="ticket-files">Attachments (images, screenshots, PDF or Word, up to 20 MB each)</Label><input id="ticket-files" ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx" className="block w-full text-sm" /></div>
          <div className="sm:col-span-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Submitting…' : 'Submit ticket'}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Ticket list: `mine` shows only tickets the signed-in person submitted; `all` shows every ticket the account may see. */
export function TicketList({ scope }: { scope: 'mine' | 'all' }) {
  const { session } = useAuth();
  const q = useQuery(ticketsOptions);
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState<TicketFilter | ''>(''); const [status, setStatus] = useState('');
  const [category, setCategory] = useState(''); const [date, setDate] = useState('');
  const [view, setView] = useState<string | null>(null); const [creating, setCreating] = useState(false);
  const uid = session?.user.id;
  const all = (q.data?.tickets ?? []).filter(t => scope === 'all' || t.created_by === uid);
  const rows = all.filter(t =>
    (!filter || ticketGroup(t.status) === filter) && (!status || t.status === status) && (!category || t.issue_type === category) &&
    (!date || liberiaDateOnly(t.created_at) === liberiaDateOnly(`${date}T12:00:00Z`)) &&
    (!search || `${t.ticket_number} ${t.subject} ${t.requester_name} ${t.assigned_name}`.toLowerCase().includes(search.toLowerCase())));
  const categories = Array.from(new Set(all.map(t => t.issue_type).filter((c): c is string => !!c))).sort();
  const statuses = Array.from(new Set(all.map(t => t.status).filter((c): c is string => !!c)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 grow sm:grow-0"><Label htmlFor="ticket-search">Search</Label><Input id="ticket-search" placeholder="Ticket number or subject" value={search} onChange={e => setSearch(e.target.value)} className="sm:w-64" /></div>
        <div><Label htmlFor="ticket-status">Status</Label><select id="ticket-status" className={SELECT} value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><Label htmlFor="ticket-category">Category</Label><select id="ticket-category" className={SELECT} value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{categories.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><Label htmlFor="ticket-date">Date submitted</Label><Input id="ticket-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
        <Button className="ml-auto" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New ticket</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ticket filters">
        <Button size="sm" variant={filter === '' ? 'default' : 'outline'} onClick={() => setFilter('')}>All ({all.length})</Button>
        {TICKET_FILTERS.map(f => <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>{f} ({all.filter(t => ticketGroup(t.status) === f).length})</Button>)}
        <div className="ml-auto"><ReportActions title={scope === 'mine' ? 'My ICT Tickets' : 'ICT Tickets'} rows={rows.map(t => ({ Number: t.ticket_number, Subject: t.subject, Category: t.issue_type, Requester: t.requester_name, Submitted: liberiaDateTime(t.created_at), Officer: t.assigned_name ?? 'Unassigned', Priority: t.priority, Status: t.status, Updated: liberiaDateTime(t.updated_at) }))} /></div>
      </div>
      {q.error && <p role="alert" className="text-destructive text-sm">Tickets could not be loaded.</p>}
      {q.isPending && <p className="text-sm text-muted-foreground">Loading tickets…</p>}
      {q.data && !rows.length && <p className="py-8 text-center text-sm text-muted-foreground">{all.length ? 'No tickets match these filters.' : 'No ICT tickets yet. Use New ticket to ask ICT for help.'}</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto border rounded-md">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left"><tr>{['Ticket number', 'Subject', 'Category', ...(scope === 'all' ? ['Requester'] : []), 'Date submitted', 'Assigned ICT Officer', 'Priority', 'Current status', 'Last updated', 'Action'].map(h => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {rows.map(t => (
                <tr key={t.id}>
                  <td className="px-3 py-2 whitespace-nowrap font-medium">{t.ticket_number}</td>
                  <td className="px-3 py-2 max-w-64 break-words">{t.subject ?? t.description}</td>
                  <td className="px-3 py-2">{t.issue_type}</td>
                  {scope === 'all' && <td className="px-3 py-2">{t.requester_name}</td>}
                  <td className="px-3 py-2 whitespace-nowrap">{liberiaDateOnly(t.created_at)}</td>
                  <td className="px-3 py-2">{t.assigned_name ?? 'Not assigned'}</td>
                  <td className="px-3 py-2"><StatusBadge value={t.priority ?? 'Medium'} /></td>
                  <td className="px-3 py-2"><TicketStatusBadge value={t.status} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{liberiaDateTime(t.updated_at)}</td>
                  <td className="px-3 py-2"><Button size="sm" variant="outline" onClick={() => setView(t.id)}>View details</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewTicket onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setView(id); }} />}
      {view && <TicketDetail id={view} onClose={() => setView(null)} />}
    </div>
  );
}
