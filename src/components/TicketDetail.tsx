import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Check, Download, Paperclip, Reply, Star } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';
import { liberiaDateOnly, liberiaDateTime } from '@/lib/time';
import { sendTicketEmail } from '@/lib/ict-tickets.functions';
import {
  RATING_LABELS, REOPEN_DAYS, TICKET_STATUS, TRACKER_STAGES, stageIndex, ticketAction, ticketActionsFor, ticketDetailOptions, ticketFileUrl,
  uploadTicketFiles, type TicketAttachment, type TicketComment, type TicketPerson,
} from '@/lib/ict-tickets';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';

const SELECT = 'h-9 w-full border rounded-md px-2 bg-background text-sm';
const STATUS_CHOICES = ['In Progress', 'Pending User Response', 'Pending Parts', 'Escalated', 'Resolved'];
const WORK_FIELDS: [string, string][] = [['work_performed', 'Work performed'], ['findings', 'Diagnostic findings'], ['equipment_replaced', 'Equipment replaced'], ['testing', 'Testing completed'], ['requirements', 'Additional requirements']];

export function TicketStatusBadge({ value }: { value: string | null }) {
  const v = value ?? 'Submitted';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS[v]?.tone ?? 'bg-secondary text-secondary-foreground'}`}>{v}</span>;
}

function Tracker({ status, assigned }: { status: string | null; assigned: boolean }) {
  const active = stageIndex(status, assigned);
  return (
    <ol aria-label="Ticket progress" className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {TRACKER_STAGES.map((s, i) => (
        <li key={s} aria-current={i === active ? 'step' : undefined} className={`rounded-md border px-2 py-2 text-center text-xs ${i === active ? 'border-primary bg-primary text-primary-foreground font-semibold' : i < active ? 'border-success/40 bg-success/10 text-success' : 'text-muted-foreground'}`}>
          <span className="flex items-center justify-center gap-1">{i < active && <Check className="h-3 w-3" />}{s}</span>
        </li>
      ))}
    </ol>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm break-words">{children || '—'}</dd></div>;
}
function Person({ title, p }: { title: string; p: TicketPerson | null }) {
  return (
    <section>
      <h3 className="font-semibold mb-2">{title}</h3>
      {p ? <dl className="grid sm:grid-cols-3 gap-3"><Field label="Name">{[p.rank, p.name].filter(Boolean).join(' ')}</Field><Field label="Position">{p.position ?? p.section}</Field><Field label="Contact">{[p.phone, p.email].filter(Boolean).join(' · ')}</Field></dl> : <p className="text-sm text-muted-foreground">Not assigned yet.</p>}
    </section>
  );
}
function Files({ files }: { files: TicketAttachment[] }) {
  if (!files.length) return null;
  const open = async (f: TicketAttachment) => { try { window.open(await ticketFileUrl(f.path), '_blank', 'noopener'); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not open the file'); } };
  return <ul className="mt-1 space-y-1">{files.map(f => <li key={f.id}><button type="button" onClick={() => open(f)} className="inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline break-all"><Download className="h-3.5 w-3.5 shrink-0" />{f.name}</button></li>)}</ul>;
}

export function TicketDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { session, hasAny } = useAuth();
  const qc = useQueryClient();
  const q = useQuery(ticketDetailOptions(id));
  const email = useServerFn(sendTicketEmail);
  const supervisor = hasAny(['ict_admin']);
  const techs = useQuery({ queryKey: ['ict-technicians'], enabled: supervisor, queryFn: async () => { const r = await supabase.rpc('ict_directory'); if (r.error) throw r.error; return (r.data ?? []).filter(o => o.is_technician); } });
  const [panel, setPanel] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [comment, setComment] = useState(''); const [replyTo, setReplyTo] = useState<TicketComment | null>(null); const [mention, setMention] = useState('');
  const [rating, setRating] = useState(0); const [ratingNote, setRatingNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));
  const run = useMutation({
    mutationFn: async ({ action, payload, files }: { action: string; payload?: Record<string, unknown>; files?: File[] }) => {
      if (!session) throw new Error('Sign in required');
      const attachments = files?.length ? await uploadTicketFiles(session.user.id, files) : [];
      return ticketAction(id, action, { ...payload, ...(attachments.length ? { attachments } : {}) });
    },
    onSuccess: async (r) => {
      toast.success('Saved');
      setPanel(null); setForm({}); setComment(''); setReplyTo(null); setMention(''); if (fileRef.current) fileRef.current.value = '';
      if (r.event_id && r.kind !== 'rating') void email({ data: { id: r.event_id, kind: r.kind } }).catch(() => undefined);
      await Promise.all(['ict-tickets', 'ict', 'notifications', 'personal', 'notification-center'].map(k => qc.invalidateQueries({ queryKey: [k] })));
    },
    onError: (e) => toast.error(e.message),
  });
  const d = q.data;
  const uid = session?.user.id;
  const t = d?.ticket;
  const techUser = d?.technician?.user_id ?? null;
  const owner = !!t && !!uid && (t.created_by === uid || d?.requester?.user_id === uid);
  const assignee = !!uid && techUser === uid;
  const actions = t ? ticketActionsFor(t, { owner, supervisor, assignee }, !!d?.rating) : [];
  const ict = supervisor || assignee;
  const people = [
    t?.created_by && t.created_by !== uid ? { id: t.created_by, label: `Requester - ${t.requester_name ?? ''}` } : null,
    techUser && techUser !== uid ? { id: techUser, label: `ICT Officer - ${d?.technician?.name ?? ''}` } : null,
  ].filter((x): x is { id: string; label: string } => x !== null);
  const roots = d?.comments.filter(c => !c.parent_id) ?? [];
  const renderComment = (c: TicketComment, depth = 0): ReactNode => (
    <div key={c.id} className={depth ? 'ml-5 border-l pl-3' : ''}>
      <div className="py-2">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm"><strong>{c.author_name}</strong><span className="text-xs rounded-full bg-secondary px-2 py-0.5">{c.is_ict ? 'ICT' : 'Requester'}</span><span className="text-xs text-muted-foreground">{liberiaDateTime(c.created_at)}</span></div>
        {c.mentions.length > 0 && <p className="text-xs text-primary">{c.mentions.map(m => `@${m.name ?? 'Staff'}`).join(' ')}</p>}
        <p className="text-sm whitespace-pre-wrap break-words">{c.body}</p>
        <Files files={d?.attachments.filter(a => a.comment_id === c.id) ?? []} />
        <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setReplyTo(c)}><Reply className="h-3 w-3" />Reply</button>
      </div>
      {d?.comments.filter(x => x.parent_id === c.id).map(x => renderComment(x, depth + 1))}
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t ? `${t.ticket_number} · ${t.subject ?? ''}` : 'ICT ticket'}</DialogTitle>
          <DialogDescription>{t ? TICKET_STATUS[t.status ?? '']?.meaning ?? 'Ticket details' : 'Loading ticket…'}</DialogDescription>
        </DialogHeader>
        {q.error && <p role="alert" className="text-destructive text-sm">This ticket could not be loaded.</p>}
        {t && d && (
          <div className="space-y-6">
            <Tracker status={t.status} assigned={!!t.assigned_to} />
            <section>
              <h3 className="font-semibold mb-2">Ticket information</h3>
              <dl className="grid sm:grid-cols-3 gap-3">
                <Field label="Ticket number">{t.ticket_number}</Field>
                <Field label="Current status"><TicketStatusBadge value={t.status} /></Field>
                <Field label="Priority">{t.priority}</Field>
                <Field label="Category">{[t.service_group, t.issue_type].filter(Boolean).join(' · ')}</Field>
                <Field label="Date submitted">{liberiaDateTime(t.created_at)}</Field>
                <Field label="Last updated">{liberiaDateTime(t.updated_at)}</Field>
                {t.started_at && <Field label="Work started">{liberiaDateTime(t.started_at)}</Field>}
                <div className="sm:col-span-3"><Field label="Description"><span className="whitespace-pre-wrap">{t.description}</span></Field></div>
              </dl>
              <Files files={d.attachments.filter(a => !a.comment_id)} />
            </section>
            <Person title="Assigned ICT Officer" p={d.technician ?? (t.assigned_name ? { name: t.assigned_name, rank: null, position: null, phone: null } : null)} />
            {ict && <Person title="Requester" p={d.requester ?? { name: t.requester_name, rank: null, position: null, phone: t.phone }} />}

            {(t.status === 'Resolved' || t.status === 'Closed') && (
              <section className="rounded-md border border-success/40 bg-success/5 p-4">
                <h3 className="font-semibold mb-2">Resolution details</h3>
                <dl className="grid sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3"><Field label="Resolution summary"><span className="whitespace-pre-wrap">{t.resolution_summary}</span></Field></div>
                  <Field label="Completion date">{liberiaDateOnly(t.resolved_at)}</Field>
                  <Field label="Technician">{t.assigned_name}</Field>
                  {t.closed_at && <Field label="Closed">{liberiaDateOnly(t.closed_at)}</Field>}
                </dl>
                {(actions.includes('accept') || (owner && actions.includes('reopen'))) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {actions.includes('accept') && <Button disabled={run.isPending} onClick={() => run.mutate({ action: 'accept' })}>Accept Resolution</Button>}
                    {owner && actions.includes('reopen') && <Button variant="outline" disabled={run.isPending} onClick={() => setPanel('reopen')}>Reopen Ticket</Button>}
                  </div>
                )}
                {owner && !actions.includes('reopen') && !supervisor && <p className="mt-2 text-xs text-muted-foreground">Tickets can be reopened within {REOPEN_DAYS} days of resolution.</p>}
              </section>
            )}

            {d.rating && <section><h3 className="font-semibold mb-1">Service rating</h3><p className="text-sm">{'★'.repeat(d.rating.rating)}{'☆'.repeat(5 - d.rating.rating)} {RATING_LABELS[d.rating.rating - 1]}</p>{d.rating.comment && <p className="text-sm text-muted-foreground">{d.rating.comment}</p>}</section>}
            {actions.includes('rate') && (
              <section>
                <h3 className="font-semibold mb-2">Rate this service</h3>
                <div role="radiogroup" aria-label="Service rating" className="flex flex-wrap items-center gap-1">
                  {RATING_LABELS.map((l, i) => <button key={l} type="button" role="radio" aria-checked={rating === i + 1} aria-label={`${i + 1} star${i ? 's' : ''} - ${l}`} onClick={() => setRating(i + 1)} className="p-1"><Star className={`h-6 w-6 ${i < rating ? 'fill-gold text-gold' : 'text-muted-foreground'}`} /></button>)}
                  <span className="ml-2 text-sm">{rating ? RATING_LABELS[rating - 1] : 'Choose a rating'}</span>
                </div>
                <Label htmlFor="rating-note" className="mt-2 block">Additional comments</Label>
                <Textarea id="rating-note" value={ratingNote} onChange={e => setRatingNote(e.target.value)} />
                <Button className="mt-2" disabled={!rating || run.isPending} onClick={() => run.mutate({ action: 'rate', payload: { rating, comment: ratingNote } })}>Submit rating</Button>
              </section>
            )}

            {(ict || panel === 'reopen') && (
              <section className="rounded-md border p-4">
                {ict && <><h3 className="font-semibold mb-2">ICT update area</h3>
                <div className="flex flex-wrap gap-2">
                  {actions.includes('review') && <Button size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate({ action: 'review' })}>Mark under review</Button>}
                  {actions.includes('assign') && <Button size="sm" variant="outline" onClick={() => setPanel('assign')}>{t.assigned_to ? 'Transfer' : 'Assign ICT Officer'}</Button>}
                  {actions.includes('start') && <Button size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate({ action: 'start' })}>Start work</Button>}
                  {actions.includes('status') && <Button size="sm" variant="outline" onClick={() => setPanel('status')}>Change status</Button>}
                  {actions.includes('update') && <Button size="sm" variant="outline" onClick={() => setPanel('update')}>Add work update</Button>}
                  {supervisor && actions.includes('reopen') && <Button size="sm" variant="outline" onClick={() => setPanel('reopen')}>Reopen</Button>}
                </div></>}
                {panel && (
                  <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); run.mutate({ action: panel, payload: form }); }}>
                    {panel === 'assign' && <div className="sm:col-span-2"><Label htmlFor="tech">ICT Officer</Label><select id="tech" required className={SELECT} value={form['technician_id'] ?? ''} onChange={e => set('technician_id', e.target.value)}><option value="">Select…</option>{(techs.data ?? []).filter(o => o.id !== t.assigned_to).map(o => <option key={o.id} value={o.id}>{o.full_name}</option>)}</select></div>}
                    {panel === 'status' && <div className="sm:col-span-2"><Label htmlFor="newstatus">New status</Label><select id="newstatus" required className={SELECT} value={form['status'] ?? ''} onChange={e => set('status', e.target.value)}><option value="">Select…</option>{STATUS_CHOICES.filter(s => s !== t.status).map(s => <option key={s}>{s}</option>)}</select></div>}
                    {panel === 'update' && WORK_FIELDS.map(([k, l]) => <div key={k}><Label htmlFor={k}>{l}</Label><Textarea id={k} value={form[k] ?? ''} onChange={e => set(k, e.target.value)} /></div>)}
                    {panel !== 'update' && <div className="sm:col-span-2"><Label htmlFor="note">{panel === 'reopen' ? 'Reason for reopening' : panel === 'status' && form['status'] === 'Resolved' ? 'Resolution summary' : panel === 'assign' ? 'Note (optional)' : 'Explanation'}</Label><Textarea id="note" required={panel !== 'assign'} value={form['note'] ?? ''} onChange={e => set('note', e.target.value)} /></div>}
                    <div className="sm:col-span-2 flex gap-2"><Button type="submit" disabled={run.isPending}>{run.isPending ? 'Saving…' : 'Save'}</Button><Button type="button" variant="ghost" onClick={() => { setPanel(null); setForm({}); }}>Cancel</Button></div>
                  </form>
                )}
              </section>
            )}

            <section>
              <h3 className="font-semibold mb-2">Service timeline</h3>
              {!d.updates.length && <p className="text-sm text-muted-foreground">No recorded activity.</p>}
              <ol className="space-y-3">
                {d.updates.map(u => (
                  <li key={u.id} className="border-l-2 border-gold pl-3">
                    <div className="text-xs text-muted-foreground">{liberiaDateTime(u.created_at)} · {u.actor_name}</div>
                    <div className="text-sm font-medium">{u.event}</div>
                    {u.note && <p className="text-sm whitespace-pre-wrap break-words">{u.note}</p>}
                    {WORK_FIELDS.filter(([k]) => u.details[k]).map(([k, l]) => <p key={k} className="text-sm"><span className="text-muted-foreground">{l}:</span> {u.details[k]}</p>)}
                  </li>
                ))}
              </ol>
            </section>

            <section>
              <h3 className="font-semibold mb-2">Comments</h3>
              {!roots.length && <p className="text-sm text-muted-foreground">No comments yet.</p>}
              <div className="divide-y">{roots.map(c => renderComment(c))}</div>
              <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); run.mutate({ action: 'comment', payload: { body: comment, parent_id: replyTo?.id ?? '', mentions: mention ? [{ user_id: mention }] : [] }, files: Array.from(fileRef.current?.files ?? []) }); }}>
                {replyTo && <p className="text-xs text-muted-foreground">Replying to {replyTo.author_name} · <button type="button" className="underline" onClick={() => setReplyTo(null)}>cancel</button></p>}
                <Label htmlFor="comment">{replyTo ? 'Your reply' : 'Add a comment'}</Label>
                <Textarea id="comment" required value={comment} onChange={e => setComment(e.target.value)} />
                <div className="grid sm:grid-cols-2 gap-2">
                  {people.length > 0 && <div><Label htmlFor="mention">Mention</Label><select id="mention" className={SELECT} value={mention} onChange={e => setMention(e.target.value)}><option value="">No one</option>{people.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>}
                  <div><Label htmlFor="comment-files" className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />Attach documents or screenshots</Label><input id="comment-files" ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx" className="block w-full text-sm" /></div>
                </div>
                <Button type="submit" disabled={run.isPending}>{run.isPending ? 'Sending…' : 'Post comment'}</Button>
              </form>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
