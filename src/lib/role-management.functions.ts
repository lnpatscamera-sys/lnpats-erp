import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

const label = (r: string) => r.split('_').map(w => ['hr', 'ict', 'iss', 'dc'].includes(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Emails the officer about an applied role change; only the person who made or approved it can trigger it. */
export const sendRoleChangeEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const row = await context.supabase.from('role_history').select('id,user_id,officer_id,old_roles,new_role,effective_date,status,changed_by,decided_by').eq('id', data.id).maybeSingle();
    const h = row.data;
    if (!h || h.status !== 'applied' || (h.changed_by !== context.userId && h.decided_by !== context.userId)) return { emailed: false };
    try {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const [u, o] = await Promise.all([
        supabaseAdmin.auth.admin.getUserById(h.user_id),
        supabaseAdmin.from('officers').select('full_name').eq('id', h.officer_id).single(),
      ]);
      const email = u.data.user?.email;
      if (!email) return { emailed: false };
      const previous = h.old_roles.filter(r => r !== 'officer').map(label).join(', ') || 'Officer';
      const effective = new Date(`${h.effective_date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
      const { sendTemplateEmail } = await import('@/lib/email-templates/send-email');
      const r = await sendTemplateEmail('role-change', email, {
        idempotencyKey: `role-change-${h.id}`,
        templateData: { name: o.data?.full_name ?? 'Officer', previous, next: label(h.new_role), effective, loginUrl: 'https://lnpats-erp.lovable.app/auth' },
      });
      return { emailed: r.sent };
    } catch (e) {
      console.error('role-change email failed', e);
      return { emailed: false };
    }
  });
