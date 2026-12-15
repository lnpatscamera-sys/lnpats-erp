import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Emails the requester about one ticket event; only the person who just made that event can trigger it. */
export const sendTicketEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), kind: z.enum(['update', 'comment']) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const db = context.supabase as unknown as import('@supabase/supabase-js').SupabaseClient;
      const row = data.kind === 'update'
        ? await db.from('ticket_updates').select('id,ticket_id,actor,actor_name,event,status,note,created_at').eq('id', data.id).maybeSingle()
        : await db.from('ticket_comments').select('id,ticket_id,author,author_name,body,created_at').eq('id', data.id).maybeSingle();
      const e = row.data as { id: string; ticket_id: string; actor?: string; author?: string; actor_name?: string; author_name?: string; event?: string; status?: string | null; note?: string | null; body?: string; created_at: string } | null;
      if (!e || (e.actor ?? e.author) !== context.userId || Date.now() - Date.parse(e.created_at) > 15 * 60000) return { emailed: false };
      const t = await db.from('tickets').select('id,ticket_number,subject,created_by,requester_name').eq('id', e.ticket_id).maybeSingle();
      const ticket = t.data as { ticket_number: string; subject: string | null; created_by: string | null; requester_name: string | null } | null;
      if (!ticket?.created_by) return { emailed: false };
      const selfOk = e.event === 'Ticket submitted' || e.status === 'Closed';
      if (ticket.created_by === context.userId && !selfOk) return { emailed: false };
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const u = await supabaseAdmin.auth.admin.getUserById(ticket.created_by);
      const email = u.data.user?.email;
      if (!email) return { emailed: false };
      const { sendTemplateEmail } = await import('@/lib/email-templates/send-email');
      const r = await sendTemplateEmail('ict-ticket-update', email, {
        idempotencyKey: `ict-ticket-${data.kind}-${e.id}`,
        templateData: {
          name: ticket.requester_name ?? 'Officer', ticketNumber: ticket.ticket_number, subject: ticket.subject ?? '',
          headline: data.kind === 'comment' ? `New comment from ${e.author_name ?? 'ICT'}` : e.event ?? 'Ticket updated',
          status: e.status ?? '', note: (data.kind === 'comment' ? e.body : e.note) ?? '', by: e.actor_name ?? e.author_name ?? '',
          url: 'https://lnpats-erp.lovable.app/my-ict-tickets',
        },
      });
      return { emailed: r.sent };
    } catch (err) {
      console.error('ict ticket email failed', err);
      return { emailed: false };
    }
  });
