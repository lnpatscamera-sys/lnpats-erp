import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { ENROLL_ROLES, generatePassword, normalizeLnpId } from './enrollment';

const enrollSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  lnpId: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9/_-]+$/, 'LNP ID may use letters, numbers, - / _'),
  phone: z.string().trim().min(5).max(30),
  classNumber: z.string().trim().max(40).default(''),
  email: z.string().trim().email().max(200),
});

export const enrollStaff = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => enrollSchema.parse(input))
  .handler(async ({ data, context }) => {
    const allowed = await context.supabase.rpc('has_any_role', { _user_id: context.userId, _roles: [...ENROLL_ROLES] });
    if (allowed.error || !allowed.data) throw new Error('Only Human Resources can enroll staff.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const lnpId = normalizeLnpId(data.lnpId);
    const email = data.email.toLowerCase();

    const existing = await supabaseAdmin.from('officers').select('id,user_id').ilike('service_number', lnpId).maybeSingle();
    if (existing.data?.user_id) throw new Error('This LNP ID Number already has an account.');

    const password = generatePassword();
    const created = await supabaseAdmin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: data.fullName, lnp_id: lnpId, must_change_password: true },
    });
    if (created.error || !created.data.user) {
      throw new Error(/already/i.test(created.error?.message ?? '') ? 'This email address already has an account.' : 'The account could not be created.');
    }
    const userId = created.data.user.id;

    const fields = { full_name: data.fullName, phone: data.phone, email, lnp_class_number: data.classNumber || null, user_id: userId };
    const officer = existing.data
      ? await supabaseAdmin.from('officers').update(fields).eq('id', existing.data.id).select('id').single()
      : await supabaseAdmin.from('officers').insert({ ...fields, service_number: lnpId, rank: 'Officer' }).select('id').single();
    if (officer.error) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new Error('The staff record could not be saved, so no account was opened.');
    }
    await supabaseAdmin.from('audit_logs').insert({
      user_id: context.userId, action: 'staff_enrolled', table_name: 'officers', record_id: officer.data.id,
      details: { lnp_id: lnpId, email, class_number: data.classNumber },
    } as never);

    const off = await supabaseAdmin.from('officers').select('official_email').eq('id', officer.data.id).single();
    const officialEmail = off.data?.official_email ?? null;
    let emailed = false;
    try {
      const { sendTemplateEmail } = await import('@/lib/email-templates/send-email');
      const r = await sendTemplateEmail('staff-account', email, {
        idempotencyKey: `staff-account-${userId}`,
        templateData: { name: data.fullName, username: lnpId, password, officialEmail, loginUrl: 'https://lnpats-erp.lovable.app/auth' },
      });
      emailed = r.sent;
    } catch (e) { console.error('staff-account email failed', e); }
    await supabaseAdmin.from('officers').update({ email_notes: emailed ? `Login details emailed ${new Date().toISOString().slice(0, 10)}` : 'Login email failed — give details privately' }).eq('id', officer.data.id);
    return { emailed, officialEmail, lnpId, email, password: emailed ? null : password };
  });

/** Resolves an LNP ID to its account email server-side, then signs in; never returns the email. */
export const signInWithLnpId = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ lnpId: z.string().trim().min(2).max(40), password: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data }) => {
    const fail = { error: 'Invalid LNP ID Number or password.' } as const;
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const o = await supabaseAdmin.from('officers').select('user_id').ilike('service_number', normalizeLnpId(data.lnpId)).not('user_id', 'is', null).maybeSingle();
    if (!o.data?.user_id) return fail;
    const u = await supabaseAdmin.auth.admin.getUserById(o.data.user_id);
    const email = u.data.user?.email;
    if (!email) return fail;
    const { createClient } = await import('@supabase/supabase-js');
    const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
    const client = createClient(process.env['SUPABASE_URL']!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } },
    });
    const s = await client.auth.signInWithPassword({ email, password: data.password });
    if (s.error || !s.data.session) return fail;
    return { access_token: s.data.session.access_token, refresh_token: s.data.session.refresh_token, server_now: Date.now() };
  });

const RESET_ORIGINS = /^(https:\/\/([a-z0-9-]+\.)*lovable\.app|https:\/\/([a-z0-9-]+\.)*lnpats\.net|http:\/\/localhost(:\d+)?)$/;

/** Sends a password-reset link to the account email for an LNP ID; always replies the same way so emails/IDs are never revealed. */
export const requestPasswordReset = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ lnpId: z.string().trim().min(2).max(200), origin: z.string().url().max(200) }).parse(input))
  .handler(async ({ data }) => {
    const ok = { ok: true } as const;
    if (!RESET_ORIGINS.test(data.origin)) return ok;
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    let email: string | undefined;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.lnpId)) email = data.lnpId.toLowerCase();
    else {
      const o = await supabaseAdmin.from('officers').select('user_id').ilike('service_number', normalizeLnpId(data.lnpId)).not('user_id', 'is', null).maybeSingle();
      if (o.data?.user_id) email = (await supabaseAdmin.auth.admin.getUserById(o.data.user_id)).data.user?.email ?? undefined;
    }
    if (!email) return ok;
    const { createClient } = await import('@supabase/supabase-js');
    const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
    const client = createClient(process.env['SUPABASE_URL']!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } },
    });
    const r = await client.auth.resetPasswordForEmail(email, { redirectTo: `${data.origin}/reset-password` });
    if (r.error) console.error('password reset failed', r.error.message);
    return ok;
  });

// Completes a password reset using the recovery token from the email link.
// Verified server-side so a wrong device clock cannot break the reset.
export const completePasswordReset = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ accessToken: z.string().min(20).max(4000), password: z.string().min(8).max(200) }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const u = await supabaseAdmin.auth.getUser(data.accessToken);
    if (u.error || !u.data.user) throw new Error('This reset link has expired. Choose "Forgot password?" again.');
    const meta = { ...(u.data.user.user_metadata ?? {}), must_change_password: false };
    const r = await supabaseAdmin.auth.admin.updateUserById(u.data.user.id, { password: data.password, user_metadata: meta });
    if (r.error) throw new Error(r.error.message);
    return { ok: true } as const;
  });

const handoverSchema = z.object({
  fromOfficerId: z.string().uuid(),
  toOfficerId: z.string().uuid(),
  reason: z.enum(['Resigned', 'Transferred', 'Retired', 'Terminated', 'Deceased']),
  note: z.string().trim().max(500).default(''),
});

/**
 * Model A post handover: the departing officer keeps their own dossier and history but loses sign-in;
 * the incoming officer takes the post/section and receives their own login with a temporary password.
 */
export const handoverPost = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => handoverSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.fromOfficerId === data.toOfficerId) throw new Error('Choose a different incoming officer.');
    const allowed = await context.supabase.rpc('has_any_role', { _user_id: context.userId, _roles: [...ENROLL_ROLES] });
    if (allowed.error || !allowed.data) throw new Error('Only Human Resources can hand over a post.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const cols = 'id,full_name,service_number,email,user_id,section_id,office_id,establishment_post_id,position,official_email,archived_at';
    const [fromR, toR] = await Promise.all([
      supabaseAdmin.from('officers').select(cols).eq('id', data.fromOfficerId).single(),
      supabaseAdmin.from('officers').select(cols).eq('id', data.toOfficerId).single(),
    ]);
    const from = fromR.data, to = toR.data;
    if (!from || !to) throw new Error('Officer record not found.');
    if (to.archived_at) throw new Error('The incoming officer record is archived.');
    if (!to.email) throw new Error('The incoming officer has no email address on file.');
    if (from.user_id && from.user_id === context.userId) throw new Error('You cannot hand over your own post.');

    // 1. Incoming officer takes over the post (reporting line follows the section automatically).
    const take = await supabaseAdmin.from('officers').update({
      section_id: from.section_id, office_id: from.office_id, establishment_post_id: from.establishment_post_id,
      position: from.position, employment_status: 'Active',
    }).eq('id', to.id);
    if (take.error) throw new Error('The incoming officer could not be assigned to the post.');

    // 2. Departing officer: post vacated, sign-in blocked; dossier and history stay.
    const leave = await supabaseAdmin.from('officers').update({ establishment_post_id: null, employment_status: data.reason }).eq('id', from.id);
    if (leave.error) throw new Error('The departing officer record could not be updated.');
    if (from.user_id) {
      await supabaseAdmin.auth.admin.updateUserById(from.user_id, { ban_duration: '876000h' });
      await supabaseAdmin.from('user_roles').delete().eq('user_id', from.user_id).neq('role', 'officer');
    }

    // 3. Incoming officer's own login with a temporary password and forced change.
    const password = generatePassword();
    let userId = to.user_id;
    const meta = { full_name: to.full_name, lnp_id: to.service_number, must_change_password: true };
    if (userId) {
      const r = await supabaseAdmin.auth.admin.updateUserById(userId, { password, ban_duration: 'none', user_metadata: meta });
      if (r.error) throw new Error('The incoming officer login could not be reset.');
    } else {
      const c = await supabaseAdmin.auth.admin.createUser({ email: to.email.toLowerCase(), password, email_confirm: true, user_metadata: meta });
      if (c.error || !c.data.user) throw new Error(/already/i.test(c.error?.message ?? '') ? 'That email already belongs to another account.' : 'The login could not be created.');
      userId = c.data.user.id;
      const link = await supabaseAdmin.from('officers').update({ user_id: userId }).eq('id', to.id);
      if (link.error) { await supabaseAdmin.auth.admin.deleteUser(userId); throw new Error('The login could not be linked to the officer.'); }
    }

    await supabaseAdmin.from('audit_logs').insert({
      user_id: context.userId, action: 'post_handover', table_name: 'officers', record_id: to.id,
      details: { from_officer: from.id, to_officer: to.id, post: from.establishment_post_id, reason: data.reason, note: data.note },
    } as never);

    let emailed = false;
    try {
      const { sendTemplateEmail } = await import('@/lib/email-templates/send-email');
      const r = await sendTemplateEmail('staff-account', to.email, {
        idempotencyKey: `staff-account-handover-${userId}-${Date.now()}`,
        templateData: { name: to.full_name, username: to.service_number, password, officialEmail: to.official_email, loginUrl: 'https://lnpats-erp.lovable.app/auth' },
      });
      emailed = r.sent;
    } catch (e) { console.error('handover email failed', e); }
    return { emailed, password: emailed ? null : password, lnpId: to.service_number };
  });
