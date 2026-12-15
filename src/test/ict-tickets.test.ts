// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachmentError, canRequesterReopen, stageIndex, ticketActionsFor, ticketGroup } from '@/lib/ict-tickets';

const db = new PGlite();
const req = '00000000-0000-0000-0000-000000000001', boss = '00000000-0000-0000-0000-000000000002', techU = '00000000-0000-0000-0000-000000000003', stranger = '00000000-0000-0000-0000-000000000004';
const oReq = '00000000-0000-0000-0000-000000000011', oBoss = '00000000-0000-0000-0000-000000000012', oTech = '00000000-0000-0000-0000-000000000013', oStr = '00000000-0000-0000-0000-000000000014';

beforeAll(async () => {
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE TYPE app_role AS ENUM('system_admin','ict_admin','ict_officer','officer','commandant');
CREATE TABLE user_roles(user_id uuid,role app_role); CREATE TABLE offices(id uuid PRIMARY KEY); CREATE TABLE sections(id uuid PRIMARY KEY,name text,office_id uuid);
CREATE TABLE officers(id uuid PRIMARY KEY,full_name text,user_id uuid,office_id uuid,section_id uuid,rank text,position text,phone text,official_email text,employment_status text DEFAULT 'Active');
CREATE FUNCTION has_any_role(uuid,app_role[]) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=$1 AND (role='system_admin' OR role=ANY($2))) $$;
CREATE FUNCTION ict_staff() RETURNS boolean LANGUAGE sql AS $$ SELECT has_any_role(auth.uid(),ARRAY['ict_admin']::app_role[]) $$;
CREATE FUNCTION ict_supervisor(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION officer_personal_only() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION audit_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TABLE audit_logs(id uuid,table_name text);
CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,title text,body text,read boolean DEFAULT false,created_at timestamptz DEFAULT now(),event_key text);
CREATE UNIQUE INDEX n_dedupe ON notifications(user_id,event_key) WHERE event_key IS NOT NULL AND user_id IS NOT NULL;
CREATE TABLE ict_records(id uuid,kind text,status text,created_by uuid,officer_id uuid,attachments jsonb);
CREATE TABLE tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ticket_number text,reported_by uuid,issue_type text,priority text,description text,status text,assigned_to uuid,created_at timestamptz DEFAULT now(),subject text,requester_name text,department_id uuid,phone text,email text,created_by uuid,resolved_at timestamptz,history jsonb NOT NULL DEFAULT '[]');
ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY ict_ticket_read ON tickets FOR SELECT USING(true);
CREATE TABLE storage.objects(name text,bucket_id text,metadata jsonb);
INSERT INTO officers(id,full_name,user_id) VALUES('${oReq}','Requester','${req}'),('${oBoss}','Supervisor','${boss}'),('${oTech}','Technician','${techU}'),('${oStr}','Stranger','${stranger}');
INSERT INTO user_roles VALUES('${req}','officer'),('${boss}','ict_admin'),('${techU}','ict_officer'),('${stranger}','officer');`);
  const sql = readFileSync('drizzle/migrations/0068_ict_ticket_tracking.sql', 'utf8');
  const a = sql.indexOf('DO $do$'), b = sql.indexOf('END $do$;') + 'END $do$;'.length;
  await db.exec(sql.slice(0, a) + sql.slice(b));
}, 30000);
afterAll(() => db.close());

const as = (id: string) => db.exec(`SET test.uid='${id}'`);
async function act(id: string | null, action: string, payload: object = {}) {
  const r = await db.query<{ r: { ticket_id: string } }>('select ict_ticket_action($1,$2,$3) r', [id ?? '00000000-0000-0000-0000-000000000000', action, payload]);
  return r.rows[0]!.r.ticket_id;
}
const status = async (id: string) => (await db.query<{ status: string }>('select status from tickets where id=$1', [id])).rows[0]!.status;
async function resolved() {
  await as(req); const id = await act(null, 'create', { subject: 'Printer', category: 'Printer Repair', description: 'Cannot print' });
  await as(boss); await act(id, 'assign', { technician_id: oTech });
  await as(techU); await act(id, 'start'); await act(id, 'status', { status: 'Resolved', note: 'Replaced toner' });
  return id;
}

describe('ticket workflow', () => {
  it('numbers a new ticket ICT-YEAR-NNN and starts it as Submitted', async () => {
    await as(req); const id = await act(null, 'create', { subject: 'Wi-Fi', category: 'Wi-Fi Issues', description: 'No signal' });
    const t = (await db.query<{ ticket_number: string; status: string; priority: string }>('select ticket_number,status,priority from tickets where id=$1', [id])).rows[0]!;
    expect(t.ticket_number).toMatch(/^ICT-\d{4}-\d{3}$/); expect(t.status).toBe('Submitted'); expect(t.priority).toBe('Medium');
  });
  it('lets only ICT supervisors assign, and only ICT change status', async () => {
    await as(req); const id = await act(null, 'create', { subject: 'ERP', category: 'ERP Support', description: 'Error' });
    await expect(act(id, 'assign', { technician_id: oTech })).rejects.toThrow('supervisor');
    await expect(act(id, 'status', { status: 'Resolved', note: 'done' })).rejects.toThrow('ICT authority');
    await as(techU); await expect(act(id, 'comment', { body: 'hi' })).rejects.toThrow('Access Denied');
    await as(boss); await act(id, 'assign', { technician_id: oTech }); expect(await status(id)).toBe('Assigned');
    await as(techU); await act(id, 'start'); expect(await status(id)).toBe('In Progress');
  });
  it('blocks other staff from a ticket that is not theirs', async () => {
    const id = await resolved(); await as(stranger);
    await expect(act(id, 'comment', { body: 'peek' })).rejects.toThrow('Access Denied');
    await expect(act(id, 'accept')).rejects.toThrow('Access Denied');
  });
  it('closes only when the requester accepts the resolution', async () => {
    const id = await resolved();
    await as(techU); await expect(act(id, 'accept')).rejects.toThrow('requester');
    await as(req); await act(id, 'accept'); expect(await status(id)).toBe('Closed');
  });
  it('lets the requester reopen with a reason within 7 days only', async () => {
    const id = await resolved(); await as(req);
    await expect(act(id, 'reopen')).rejects.toThrow('reason');
    await act(id, 'reopen', { note: 'Still broken' }); expect(await status(id)).toBe('Reopened');
    const old = await resolved(); await db.query("update tickets set resolved_at=now()-interval '8 days' where id=$1", [old]);
    await as(req); await expect(act(old, 'reopen', { note: 'Late' })).rejects.toThrow('7 days');
  });
  it('accepts one 1-5 rating from the requester after resolution', async () => {
    const id = await resolved();
    await as(techU); await expect(act(id, 'rate', { rating: 5 })).rejects.toThrow('requester');
    await as(req); await expect(act(id, 'rate', { rating: 6 })).rejects.toThrow('1 to 5');
    await act(id, 'rate', { rating: 4, comment: 'Quick' }); await expect(act(id, 'rate', { rating: 5 })).rejects.toThrow('already');
  });
  it('notifies the requester of assignment and resolution, and keeps a full timeline', async () => {
    const id = await resolved();
    const n = (await db.query<{ body: string }>("select body from notifications where user_id=$1 and title like 'ICT ticket%' order by created_at", [req])).rows.map(r => r.body).join('|');
    expect(n).toContain('has been assigned to Technician'); expect(n).toContain('has been resolved');
    const ev = (await db.query<{ event: string }>('select event from ticket_updates where ticket_id=$1 order by created_at', [id])).rows.map(r => r.event);
    expect(ev).toEqual(['Ticket submitted', 'Assigned to Technician', 'Work started', 'Issue resolved - awaiting requester confirmation']);
  });
});

describe('ticket screen rules', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  it('allows requester reopening for 7 days after resolution', () => {
    expect(canRequesterReopen('Resolved', '2027-01-04T12:00:00Z', now)).toBe(true);
    expect(canRequesterReopen('Closed', '2027-01-03T11:00:00Z', now)).toBe(false);
    expect(canRequesterReopen('In Progress', '2027-01-09T12:00:00Z', now)).toBe(false);
  });
  it('offers the requester accept, reopen and rate on a resolved ticket but no ICT actions', () => {
    const a = ticketActionsFor({ status: 'Resolved', assigned_to: 'x', resolved_at: '2027-01-09T12:00:00Z' }, { owner: true, supervisor: false, assignee: false }, false, now);
    expect(a).toEqual(['comment', 'accept', 'reopen', 'rate']);
  });
  it('offers an assigned ICT officer work actions but not assignment', () => {
    const a = ticketActionsFor({ status: 'Assigned', assigned_to: 'x', resolved_at: null }, { owner: false, supervisor: false, assignee: true }, false, now);
    expect(a).toEqual(['comment', 'start', 'status', 'update']);
  });
  it('places side statuses on the tracker and groups filters', () => {
    expect(stageIndex('Pending Parts')).toBe(3); expect(stageIndex('Closed')).toBe(5); expect(stageIndex('Submitted')).toBe(0);
    expect(ticketGroup('Pending User Response')).toBe('Pending'); expect(ticketGroup('Escalated')).toBe('Open');
  });
  it('rejects attachments over 20 MB or of other file types', () => {
    expect(attachmentError({ name: 'a.pdf', size: 21 * 1024 * 1024 })).toContain('20 MB');
    expect(attachmentError({ name: 'a.exe', size: 10 })).toContain('only images');
    expect(attachmentError({ name: 'shot.PNG', size: 10 })).toBeNull();
  });
});
