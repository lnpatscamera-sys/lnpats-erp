// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canSubmitNightOd, nightOdTone, platoonCounts, totalElementFor } from '@/lib/night-od';
import { canOpenOfficerPath } from '@/lib/officer-access';
import { notificationDestination } from '@/lib/notification-navigation';

const today = '2026-12-17';
const duty = (duty_date: string, reported = false) => [{ duty_date, reported }];

describe('Night OD dashboard button colour', () => {
  it('is green on the duty date', () => expect(nightOdTone(duty('2026-12-17'), today).tone).toBe('today'));
  it.each(['2026-12-18', '2026-12-20', '2026-12-24'])('is orange from 7 days down to 1 day before (%s)', d => expect(nightOdTone(duty(d), today).tone).toBe('soon'));
  it('is white when the duty is more than 7 days away', () => expect(nightOdTone(duty('2026-12-25'), today).tone).toBe('far'));
  it('is white when the officer is not selected', () => expect(nightOdTone([], today).tone).toBe('far'));
  it('is white once a past duty is over', () => expect(nightOdTone(duty('2026-12-10'), today).tone).toBe('far'));
  it('uses the nearest duty when several are scheduled', () => expect(nightOdTone([...duty('2027-02-01'), ...duty('2026-12-19')], today)).toEqual({ tone: 'soon', label: 'Duty in 2 days' }));
  it('stays green the morning after until the report is in', () => { expect(nightOdTone(duty('2026-12-16'), today).tone).toBe('today'); expect(nightOdTone(duty('2026-12-16', true), today).tone).toBe('far'); });
});

describe('Night OD report window and access', () => {
  it('opens on the duty date and the day after, once', () => {
    expect(canSubmitNightOd('2026-12-17', today, false)).toBe(true);
    expect(canSubmitNightOd('2026-12-16', today, false)).toBe(true);
    expect(canSubmitNightOd('2026-12-18', today, false)).toBe(false);
    expect(canSubmitNightOd('2026-12-15', today, false)).toBe(false);
    expect(canSubmitNightOd('2026-12-17', today, true)).toBe(false);
  });
  it.each([['officer'], ['officer', 'instructor'], ['officer', 'ict_officer'], ['officer', 'storekeeper']] as const)('lets %j open the Night OD page', (...roles) => expect(canOpenOfficerPath(roles, '/night-od')).toBe(true));
  it('opens Night OD notices on the Night OD page', () => expect(notificationDestination({ title: 'Night OD duty assigned', body: 'You are selected to work as Night OD', event_key: 'night-od:1' }, ['officer'])).toBe('/night-od'));
});

describe('Night OD database rules', () => {
  const db = new PGlite();
  const hr = '10000000-0000-4000-8000-000000000001', od = '10000000-0000-4000-8000-000000000002', other = '10000000-0000-4000-8000-000000000003', a6 = '10000000-0000-4000-8000-000000000004';
  const office = '20000000-0000-4000-8000-000000000001';
  const as = (id: string) => db.exec(`SELECT set_config('test.uid','${id}',false)`);
  const roster = async (offset: number) => (await db.query<{ id: string }>(`INSERT INTO night_od_roster(officer_id,officer_name,officer_rank,duty_date,assigned_by) VALUES('${od}','Night Officer','Sergeant',(now() AT TIME ZONE 'Africa/Monrovia')::date+${offset},'${hr}') RETURNING id`)).rows[0]?.id ?? '';
  const payload = (platoons: unknown, incidents = 'No incident', sick_call_response = 'Taken to the clinic') => JSON.stringify({ platoons, incidents, sick_call_response, incident_response: 'Reported to the duty commander' });
  const good = [{ platoon: 'Platoon 1', male: 30, female: 12, sick_call: 2, on_pass: 1, total_element: 50, dismissed: 3 }, { platoon: 'Platoon 2', male: 28, female: 10, sick_call: 0, on_pass: 3, total_element: 45, dismissed: 2 }];

  beforeAll(async () => {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role; CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
      CREATE TYPE public.app_role AS ENUM ('officer','hr_admin','hr_officer','system_admin');
      CREATE TABLE user_roles(user_id uuid, role app_role);
      CREATE TABLE offices(id uuid PRIMARY KEY, name text);
      CREATE TABLE officers(id uuid PRIMARY KEY, user_id uuid, full_name text, rank text, employment_status text, created_at timestamptz DEFAULT now());
      CREATE TABLE reporting_lines(kind text, office_id uuid, officer_id uuid);
      CREATE TABLE notifications(user_id uuid, title text, body text, event_key text);
      CREATE TABLE audit_logs(user_id uuid, user_email text, action text, table_name text, record_id text, details jsonb, previous_details jsonb, ip_address text);
      CREATE TABLE profiles(id uuid, email text);
      CREATE FUNCTION has_any_role(_u uuid, _r app_role[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=_u AND (role=ANY(_r) OR role='system_admin')) $$;
      CREATE FUNCTION hr_staff() RETURNS boolean LANGUAGE sql AS $$ SELECT has_any_role(auth.uid(),ARRAY['hr_admin','hr_officer']::app_role[]) $$;
      CREATE FUNCTION command_notify(_user uuid,_title text,_body text,_key text) RETURNS void LANGUAGE sql AS $$ INSERT INTO notifications VALUES(_user,_title,_body,_key) $$;
      CREATE FUNCTION audit_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO audit_logs(table_name,action) VALUES(TG_TABLE_NAME,TG_OP); RETURN coalesce(NEW,OLD); END $$;
      INSERT INTO user_roles VALUES('${hr}','hr_officer'),('${od}','officer'),('${other}','officer'),('${a6}','officer');
      INSERT INTO offices VALUES('${office}','Assistant Commissioner for Administration');
      INSERT INTO officers(id,user_id,full_name,rank,employment_status) VALUES('${hr}','${hr}','HR Officer','Inspector','Active'),('${od}','${od}','Night Officer','Sergeant','Active'),('${other}','${other}','Other Officer','Corporal','Active'),('${a6}','${a6}','A Six','ACP','Active');
      INSERT INTO reporting_lines VALUES('Department Head','${office}','${a6}');
    `);
    await db.exec(readFileSync('drizzle/migrations/0074_night_od_roster_and_reports.sql', 'utf8'));
    await db.exec(readFileSync('drizzle/migrations/0075_night_od_responses.sql', 'utf8'));
    await db.exec(readFileSync('drizzle/migrations/0076_night_od_report_audit_privacy.sql', 'utf8'));
    await db.exec(readFileSync('drizzle/migrations/0077_night_od_platoon_element_dismissed.sql', 'utf8'));
    await db.exec(readFileSync('drizzle/migrations/0078_night_od_automatic_total_element.sql', 'utf8'));
    await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;');
  }, 30000);
  afterAll(() => db.close());

  it('lets only Human Resource staff make the roster, and notifies the officer', async () => {
    await as(od);
    await expect(db.query(`SELECT night_od_assign('${od}',current_date+3,null)`)).rejects.toThrow(/Only Human Resource/);
    await as(a6);
    await expect(db.query(`SELECT night_od_assign('${od}',current_date+3,null)`)).rejects.toThrow(/Only Human Resource/);
    await as(hr);
    await db.query(`SELECT night_od_assign('${od}',current_date+3,'Main gate')`);
    await expect(db.query(`SELECT night_od_assign('${od}',current_date+3,null)`)).rejects.toThrow(/already Night OD/);
    await expect(db.query(`SELECT night_od_assign('${od}',current_date-1,null)`)).rejects.toThrow(/today or a later date/);
    expect((await db.query(`SELECT 1 FROM notifications WHERE user_id='${od}' AND title='Night OD duty assigned'`)).rows).toHaveLength(1);
  });

  it('accepts the head count only from the selected officer, from the duty date', async () => {
    const future = await roster(2), tonight = await roster(0);
    await as(other);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload(good)])).rejects.toThrow(/Only the officer selected/);
    await as(od);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [future, payload(good)])).rejects.toThrow(/from your duty date/);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload([])])).rejects.toThrow(/at least one platoon/);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload(good, '')])).rejects.toThrow(/incidents/);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload([{ ...good[0], male: -1 }])])).rejects.toThrow(/whole number/);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload([good[0], good[0]])])).rejects.toThrow(/entered twice/);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload(good, 'No incident', '')])).rejects.toThrow(/response taken for the recruits on sick call/);
    await db.query(`SELECT night_od_submit($1,$2)`, [await roster(-1), payload([{ ...good[0], sick_call: 0 }], 'No incident', '')]);
    for (const key of ['dismissed']) {
      for (const value of [-1, 1.5, 'bad', null]) await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload([{ ...good[0], [key]: value }])])).rejects.toThrow(/non-negative whole number/);
    }
    await db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload(good, 'Recruit fainted at 02:00; taken to clinic')]);
    const r = (await db.query<{ total_male: number; total_female: number; total_sick_call: number; total_on_pass: number; incidents: string; sick_call_response: string; incident_response: string }>(`SELECT total_male,total_female,total_sick_call,total_on_pass,incidents,sick_call_response,incident_response FROM night_od_reports WHERE roster_id=$1`, [tonight])).rows[0];
    expect((await db.query<{ platoons: unknown }>(`SELECT platoons FROM night_od_reports WHERE roster_id=$1`, [tonight])).rows[0]?.platoons).toEqual(good.map(p => ({ ...p, total_element: p.male + p.female })));
    expect(r).toEqual({ total_male: 58, total_female: 22, total_sick_call: 2, total_on_pass: 4, incidents: 'Recruit fainted at 02:00; taken to clinic', sick_call_response: 'Taken to the clinic', incident_response: 'Reported to the duty commander' });
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [tonight, payload(good)])).rejects.toThrow(/already submitted/);
    const audit = (await db.query<{ details: Record<string, unknown> }>(`SELECT details FROM audit_logs WHERE table_name='night_od_reports'`)).rows;
    expect(audit.length).toBe(2);
    for (const a of audit) expect(Object.keys(a.details).sort()).toEqual(['duty_date', 'id', 'officer_id', 'roster_id', 'submitted_at', 'submitted_by']);
    expect((await db.query<{ reported: boolean }>(`SELECT reported FROM night_od_roster WHERE id=$1`, [tonight])).rows[0]?.reported).toBe(true);
    expect((await db.query(`SELECT 1 FROM notifications WHERE user_id='${a6}' AND title='Night OD report received'`)).rows).toHaveLength(2);
    await as(hr);
    await expect(db.query(`SELECT night_od_remove($1)`, [tonight])).rejects.toThrow(/cannot be removed/);
    await db.query(`SELECT night_od_remove($1)`, [future]);
  });

  it('accepts the report the day after the duty and closes it after that', async () => {
    const old = await roster(-2);
    await as(od);
    await expect(db.query(`SELECT night_od_submit($1,$2)`, [old, payload(good)])).rejects.toThrow(/has passed/);
  });

  it('shows reports to the writer and A-6 only, and duties to the officer, HR and A-6', async () => {
    await db.exec('SET ROLE authenticated');
    const count = async (table: string) => (await db.query(`SELECT 1 FROM ${table}`)).rows.length;
    await as(od); expect(await count('night_od_reports')).toBe(2); expect(await count('night_od_roster')).toBeGreaterThan(0);
    await as(a6); expect(await count('night_od_reports')).toBe(2);
    await as(hr); expect(await count('night_od_reports')).toBe(0); expect(await count('night_od_roster')).toBeGreaterThan(0);
    await as(other); expect(await count('night_od_reports')).toBe(0); expect(await count('night_od_roster')).toBe(0);
    await expect(db.query(`INSERT INTO night_od_roster(officer_id,officer_name,duty_date,assigned_by) VALUES('${other}','x',current_date,'${other}')`)).rejects.toThrow(/permission denied/);
    await expect(db.query(`UPDATE night_od_reports SET incidents='x'`)).rejects.toThrow(/permission denied/);
    await db.exec('RESET ROLE');
  });
});

describe('Night OD platoon report fields', () => {
  it.each([[30, 12, 42], [0, 0, 0], [99999, 99999, 199998]])('adds Male %s and Female %s to give Total Element %s', (male, female, expected) => expect(totalElementFor(male, female)).toBe(expected));
  it('updates the total from input figures and treats empty inputs as zero', () => { expect(totalElementFor('30', '12')).toBe(42); expect(totalElementFor('31', '12')).toBe(43); expect(totalElementFor('', '')).toBe(0); });
  it('calculates Total Element as Male + Female instead of an entered total', () => {
    expect(platoonCounts([{ platoon: 'A', male: 30, female: 12, total_element: 50, dismissed: 3 }])[0]).toMatchObject({ total_element: 42, dismissed: 3 });
  });
  it('calculates Total Element for older reports without inventing Dismissed', () => {
    expect(platoonCounts([{ platoon: 'A', male: 30, female: 12 }])[0]).toMatchObject({ total_element: 42, dismissed: null });
  });
});
