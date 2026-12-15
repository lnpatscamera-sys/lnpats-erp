import { queryOptions } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

/** Ticket tracking tables are read through an untyped handle with the row types below. */
const db = supabase as unknown as SupabaseClient;

export const TICKET_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export const SERVICE_CATEGORIES: Record<string, readonly string[]> = {
  'Hardware Support': ['Computer Repair', 'Printer Repair', 'Projector Repair', 'CCTV Maintenance', 'Network Equipment'],
  'Software Support': ['Operating System Issues', 'Application Installation', 'Software Configuration', 'ERP Support'],
  'Network Support': ['Internet Connectivity', 'Wi-Fi Issues', 'Network Access'],
  'User Account Support': ['Password Reset', 'Account Activation', 'Access Request'],
  'ICT Equipment Request': ['Desktop Computer', 'Laptop', 'Printer', 'Network Device', 'Accessories'],
  'Other ICT Services': ['General Technical Assistance', 'ICT Consultation', 'Special Request'],
};
export function serviceGroup(category: string) {
  return Object.keys(SERVICE_CATEGORIES).find(g => SERVICE_CATEGORIES[g]?.includes(category)) ?? 'Other ICT Services';
}

export const TICKET_STATUS: Record<string, { meaning: string; tone: string }> = {
  Submitted: { meaning: 'Ticket has been received.', tone: 'bg-blue-100 text-blue-800' },
  'Under Review': { meaning: 'ICT Section is reviewing the issue.', tone: 'bg-orange-100 text-orange-800' },
  Assigned: { meaning: 'Ticket assigned to an ICT Officer.', tone: 'bg-purple-100 text-purple-800' },
  'In Progress': { meaning: 'ICT Officer is actively working on the issue.', tone: 'bg-yellow-100 text-yellow-900' },
  'Pending User Response': { meaning: 'ICT requires additional information from you.', tone: 'bg-orange-50 text-orange-700' },
  'Pending Parts': { meaning: 'Repair requires equipment, spare parts or approval.', tone: 'bg-orange-200 text-orange-900' },
  Escalated: { meaning: 'Issue referred to senior ICT personnel.', tone: 'bg-red-100 text-red-800' },
  Resolved: { meaning: 'ICT completed the task. Awaiting your confirmation.', tone: 'bg-green-100 text-green-800' },
  Closed: { meaning: 'Requester accepted the resolution.', tone: 'bg-green-700 text-white' },
  Reopened: { meaning: 'Requester reopened the ticket.', tone: 'bg-red-50 text-red-700' },
};
export const TICKET_STATUSES = Object.keys(TICKET_STATUS);
export const TRACKER_STAGES = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Closed'] as const;
/** Position of a status on the six-step tracker; side statuses sit on the step they interrupt. */
export function stageIndex(status: string | null, assigned = false): number {
  switch (status) {
    case 'Under Review': return 1;
    case 'Assigned': return 2;
    case 'In Progress': case 'Pending User Response': case 'Pending Parts': case 'Escalated': return 3;
    case 'Resolved': return 4;
    case 'Closed': return 5;
    case 'Reopened': return assigned ? 2 : 0;
    default: return 0;
  }
}
export const TICKET_FILTERS = ['Open', 'In Progress', 'Pending', 'Resolved', 'Closed'] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];
export function ticketGroup(status: string | null): TicketFilter {
  if (status === 'Closed') return 'Closed';
  if (status === 'Resolved') return 'Resolved';
  if (status === 'In Progress') return 'In Progress';
  if (status === 'Pending User Response' || status === 'Pending Parts') return 'Pending';
  return 'Open';
}
export const isOpenTicket = (status: string | null) => status !== 'Resolved' && status !== 'Closed';

export const REOPEN_DAYS = 7;
export function canRequesterReopen(status: string | null, resolvedAt: string | null, now: Date = new Date()) {
  if (status !== 'Resolved' && status !== 'Closed') return false;
  if (!resolvedAt) return false;
  return now.getTime() - Date.parse(resolvedAt) <= REOPEN_DAYS * 86400000;
}
export type TicketRole = { owner: boolean; supervisor: boolean; assignee: boolean };
/** Actions offered on a ticket; the database re-checks every one. */
export function ticketActionsFor(t: { status: string | null; assigned_to: string | null; resolved_at: string | null }, r: TicketRole, rated: boolean, now: Date = new Date()) {
  const s = t.status ?? 'Submitted', ict = r.supervisor || r.assignee, done = s === 'Resolved' || s === 'Closed';
  const a: string[] = ['comment'];
  if (r.supervisor && (s === 'Submitted' || s === 'Reopened')) a.push('review');
  if (r.supervisor && !done) a.push('assign');
  if (ict && t.assigned_to && ['Assigned', 'Reopened', 'Under Review', 'Pending User Response', 'Pending Parts', 'Escalated'].includes(s)) a.push('start');
  if (ict && !done) a.push('status');
  if (ict && s !== 'Closed') a.push('update');
  if (r.owner && s === 'Resolved') a.push('accept');
  if (done && (r.supervisor || (r.owner && canRequesterReopen(s, t.resolved_at, now)))) a.push('reopen');
  if (r.owner && done && !rated) a.push('rate');
  return a;
}
export const RATING_LABELS = ['Very Poor', 'Poor', 'Average', 'Good', 'Excellent'] as const;
export function hoursBetween(from: string | null, to: string | null) {
  if (!from || !to) return null;
  return Math.max(0, (Date.parse(to) - Date.parse(from)) / 3600000);
}
export function averageHours(values: (number | null)[]) {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
export function formatHours(h: number | null) {
  if (h === null) return '—';
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`;
}
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const ATTACHMENT_TYPES = /\.(png|jpe?g|gif|webp|bmp|pdf|docx?)$/i;
export function attachmentError(file: { name: string; size: number }) {
  if (!ATTACHMENT_TYPES.test(file.name)) return `${file.name}: only images, PDF and Word documents can be attached`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `${file.name}: larger than 20 MB`;
  if (file.size === 0) return `${file.name}: file is empty`;
  return null;
}

export type Ticket = {
  id: string; ticket_number: string | null; subject: string | null; description: string | null; issue_type: string | null;
  service_group: string | null; priority: string | null; status: string | null; created_at: string | null; updated_at: string;
  created_by: string | null; reported_by: string | null; requester_name: string | null; department_id: string | null;
  phone: string | null; email: string | null; assigned_to: string | null; assigned_name: string | null;
  started_at: string | null; first_response_at: string | null; resolved_at: string | null; closed_at: string | null; resolution_summary: string | null;
};
export type TicketUpdate = { id: string; ticket_id: string; actor: string | null; actor_name: string; is_ict: boolean; event: string; status: string | null; note: string | null; details: Record<string, string>; created_at: string };
export type TicketComment = { id: string; ticket_id: string; parent_id: string | null; author: string; author_name: string; is_ict: boolean; body: string; mentions: { user_id: string; name: string | null }[]; created_at: string };
export type TicketAttachment = { id: string; ticket_id: string; comment_id: string | null; path: string; name: string; size: number | null; uploaded_by: string; uploader_name: string; created_at: string };
export type TicketRating = { id: string; ticket_id: string; rating: number; comment: string | null; rated_by: string; created_at: string };
export type TicketPerson = { user_id?: string | null; name: string | null; rank: string | null; position: string | null; phone: string | null; email?: string | null; section?: string | null };

async function pages<T>(run: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) {
    const r = await run(from, from + 499);
    if (r.error) throw new Error(r.error.message);
    const got = (r.data ?? []) as T[];
    rows.push(...got);
    if (got.length < 500) return rows;
  }
}
/** Every ticket the signed-in account may see (own, assigned, or all for ICT supervisors). */
export async function fetchTickets() {
  return pages<Ticket>((a, b) => db.from('tickets').select('*').order('created_at', { ascending: false }).order('id').range(a, b));
}
export async function fetchRatings() {
  return pages<TicketRating>((a, b) => db.from('ticket_ratings').select('*').order('created_at', { ascending: false }).order('id').range(a, b));
}
const LIVE = { refetchInterval: 15000, refetchOnWindowFocus: true } as const;
export const ticketsOptions = queryOptions({ queryKey: ['ict-tickets'], queryFn: async () => ({ tickets: await fetchTickets(), ratings: await fetchRatings() }), ...LIVE });
export const ticketDetailOptions = (id: string) => queryOptions({
  queryKey: ['ict-tickets', id],
  queryFn: async () => {
    const [ticket, updates, comments, attachments, ratings, people] = await Promise.all([
      db.from('tickets').select('*').eq('id', id).maybeSingle(),
      db.from('ticket_updates').select('*').eq('ticket_id', id).order('created_at').order('id'),
      db.from('ticket_comments').select('*').eq('ticket_id', id).order('created_at').order('id'),
      db.from('ticket_attachments').select('*').eq('ticket_id', id).order('created_at').order('id'),
      db.from('ticket_ratings').select('*').eq('ticket_id', id),
      db.rpc('ict_ticket_people', { _id: id }),
    ]);
    for (const r of [ticket, updates, comments, attachments, ratings, people]) if (r.error) throw new Error(r.error.message);
    if (!ticket.data) throw new Error('Ticket not found');
    const p = (people.data ?? {}) as { technician?: TicketPerson | null; requester?: TicketPerson | null };
    return {
      ticket: ticket.data as Ticket, updates: (updates.data ?? []) as TicketUpdate[], comments: (comments.data ?? []) as TicketComment[],
      attachments: (attachments.data ?? []) as TicketAttachment[], rating: ((ratings.data ?? []) as TicketRating[])[0] ?? null,
      technician: p.technician ?? null, requester: p.requester ?? null,
    };
  },
  ...LIVE,
});
export type TicketDetailData = Awaited<ReturnType<NonNullable<ReturnType<typeof ticketDetailOptions>['queryFn']>>>;

export type TicketActionResult = { ticket_id: string; event_id: string | null; kind: 'update' | 'comment' | 'rating' };
export async function ticketAction(id: string | null, action: string, payload: Record<string, unknown> = {}) {
  const r = await db.rpc('ict_ticket_action', { _id: id ?? '00000000-0000-0000-0000-000000000000', _action: action, _payload: payload });
  if (r.error) throw new Error(r.error.message);
  return r.data as TicketActionResult;
}
export async function uploadTicketFiles(userId: string, files: File[]) {
  for (const f of files) { const e = attachmentError(f); if (e) throw new Error(e); }
  return Promise.all(files.map(async f => {
    const path = `${userId}/${crypto.randomUUID()}/${f.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const r = await supabase.storage.from('ict-files').upload(path, f);
    if (r.error) throw new Error(r.error.message);
    return { path, name: f.name };
  }));
}
export async function ticketFileUrl(path: string) {
  const r = await supabase.storage.from('ict-files').createSignedUrl(path, 300, { download: true });
  if (r.error) throw new Error(r.error.message);
  return r.data.signedUrl;
}

/** Management report rows built from tickets and ratings. */
export function ticketReports(tickets: Ticket[], ratings: TicketRating[], officeName: (id: string | null) => string) {
  const rated = new Map(ratings.map(r => [r.ticket_id, r]));
  const base = (t: Ticket) => ({ Number: t.ticket_number, Subject: t.subject, Category: t.issue_type, Priority: t.priority, Status: t.status, Requester: t.requester_name, Officer: t.assigned_name ?? 'Unassigned', Submitted: t.created_at });
  const group = <K extends string>(key: (t: Ticket) => K) => tickets.reduce<Record<string, Ticket[]>>((a, t) => { (a[key(t)] ??= []).push(t); return a; }, {});
  const month = group(t => (t.created_at ?? '').slice(0, 7) || 'Unknown');
  const byOfficer = group(t => t.assigned_name ?? 'Unassigned');
  const byDept = group(t => officeName(t.department_id));
  const avgRating = (list: Ticket[]) => { const v = list.map(t => rated.get(t.id)?.rating).filter((x): x is number => x !== undefined); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—'; };
  return [
    { title: 'Ticket Volume', rows: Object.entries(month).sort().map(([Month, l]) => ({ Month, Submitted: l.length, Open: l.filter(t => isOpenTicket(t.status)).length, Resolved: l.filter(t => t.status === 'Resolved').length, Closed: l.filter(t => t.status === 'Closed').length })) },
    { title: 'Resolution Time', rows: tickets.filter(t => t.resolved_at).map(t => ({ ...base(t), Resolved: t.resolved_at, 'First response': formatHours(hoursBetween(t.created_at, t.first_response_at)), 'Resolution time': formatHours(hoursBetween(t.created_at, t.resolved_at)) })) },
    { title: 'ICT Officer Performance', rows: Object.entries(byOfficer).map(([Officer, l]) => ({ Officer, Assigned: l.length, Open: l.filter(t => isOpenTicket(t.status)).length, Resolved: l.filter(t => !isOpenTicket(t.status)).length, 'Average resolution': formatHours(averageHours(l.map(t => hoursBetween(t.created_at, t.resolved_at)))), 'Average rating': avgRating(l) })) },
    { title: 'User Satisfaction Ratings', rows: ratings.map(r => { const t = tickets.find(x => x.id === r.ticket_id); return { Number: t?.ticket_number, Subject: t?.subject, Officer: t?.assigned_name ?? 'Unassigned', Requester: t?.requester_name, Rating: `${r.rating} - ${RATING_LABELS[r.rating - 1] ?? ''}`, Comment: r.comment, Date: r.created_at }; }) },
    { title: 'Open Tickets', rows: tickets.filter(t => isOpenTicket(t.status)).map(base) },
    { title: 'Closed Tickets', rows: tickets.filter(t => t.status === 'Closed').map(t => ({ ...base(t), Closed: t.closed_at })) },
    { title: 'Department ICT Requests', rows: Object.entries(byDept).map(([Department, l]) => ({ Department, Requests: l.length, Open: l.filter(t => isOpenTicket(t.status)).length, Resolved: l.filter(t => !isOpenTicket(t.status)).length })) },
  ];
}
