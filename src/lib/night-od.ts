import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { liberiaDateOnly } from './time';

export type NightOdDuty = Database['public']['Tables']['night_od_roster']['Row'];
export type NightOdReport = Database['public']['Tables']['night_od_reports']['Row'];
export type PlatoonCount = { platoon: string; male: number; female: number; sick_call: number; on_pass: number; total_element: number | null; dismissed: number | null };
export type NightOdTone = 'today' | 'soon' | 'far';
/** Mirrors hr_staff() in the database: the roles that make the Night OD roster. */
export const NIGHT_OD_ROSTER_ROLES = ['hr_admin', 'hr_officer'] as const;

/** Whole days from today to a date, both YYYY-MM-DD in Liberia time. */
export function daysUntil(date: string, today: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Mirrors night_od_submit: the report is accepted on the duty date or the day after, once. */
export function canSubmitNightOd(dutyDate: string, today: string, reported: boolean) {
  const days = daysUntil(dutyDate, today);
  return !reported && (days === 0 || days === -1);
}

/**
 * Dashboard button colour: green on the duty date, orange from 7 days down to 1 day before,
 * white when the next duty is more than 7 days away or none is scheduled.
 * A duty from last night whose report is still missing also stays green.
 */
export function nightOdTone(duties: readonly { duty_date: string; reported: boolean }[], today: string): { tone: NightOdTone; label: string } {
  if (duties.some(d => d.duty_date === today)) return { tone: 'today', label: 'On duty today' };
  if (duties.some(d => daysUntil(d.duty_date, today) === -1 && !d.reported)) return { tone: 'today', label: 'Report due' };
  const next = duties.map(d => d.duty_date).filter(d => d > today).sort()[0];
  if (!next) return { tone: 'far', label: '' };
  const days = daysUntil(next, today);
  if (days <= 7) return { tone: 'soon', label: days === 1 ? 'Duty tomorrow' : `Duty in ${days} days` };
  return { tone: 'far', label: `Next duty ${liberiaDateOnly(`${next}T00:00:00Z`)}` };
}

export function totalElementFor(male: number | string, female: number | string) {
  return (Number(male) || 0) + (Number(female) || 0);
}

export function platoonCounts(value: unknown): PlatoonCount[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(v => v && typeof v === 'object' && !Array.isArray(v)
    ? [{ platoon: String((v as Record<string, unknown>)['platoon'] ?? ''), male: Number((v as Record<string, unknown>)['male'] ?? 0), female: Number((v as Record<string, unknown>)['female'] ?? 0), sick_call: Number((v as Record<string, unknown>)['sick_call'] ?? 0), on_pass: Number((v as Record<string, unknown>)['on_pass'] ?? 0), total_element: totalElementFor(Number((v as Record<string, unknown>)['male'] ?? 0), Number((v as Record<string, unknown>)['female'] ?? 0)), dismissed: (v as Record<string, unknown>)['dismissed'] == null ? null : Number((v as Record<string, unknown>)['dismissed']) }]
    : []);
}

/** The signed-in officer's own duties and reports. */
export const myNightOdOptions = (userId: string) => queryOptions({
  queryKey: ['night-od', 'mine', userId],
  queryFn: async () => {
    const me = await supabase.rpc('night_od_my_officer');
    if (me.error) throw me.error;
    if (!me.data) return { duties: [] as NightOdDuty[], reports: [] as NightOdReport[] };
    const [duties, reports] = await Promise.all([
      supabase.from('night_od_roster').select('*').eq('officer_id', me.data).order('duty_date', { ascending: false }).order('id').limit(200),
      supabase.from('night_od_reports').select('*').eq('officer_id', me.data).order('duty_date', { ascending: false }).order('id').limit(200),
    ]);
    if (duties.error) throw duties.error;
    if (reports.error) throw reports.error;
    return { duties: duties.data, reports: reports.data };
  },
});

/** True for the Assistant Commissioner for Administration (A-6), who receives the reports. */
export const nightOdRecipientOptions = queryOptions({
  queryKey: ['night-od', 'recipient'],
  queryFn: async () => { const r = await supabase.rpc('night_od_recipient'); if (r.error) throw r.error; return r.data === true; },
});

/** Whole roster; the database returns it only to HR and A-6. */
export const nightOdRosterOptions = queryOptions({
  queryKey: ['night-od', 'roster'],
  queryFn: async () => { const r = await supabase.from('night_od_roster').select('*').order('duty_date', { ascending: false }).order('id').limit(300); if (r.error) throw r.error; return r.data; },
});

/** Reports received; the database returns other officers' reports only to A-6. */
export const nightOdReportsOptions = queryOptions({
  queryKey: ['night-od', 'reports'],
  queryFn: async () => { const r = await supabase.from('night_od_reports').select('*').order('duty_date', { ascending: false }).order('id').limit(300); if (r.error) throw r.error; return r.data; },
});

export const nightOdOfficersOptions = queryOptions({
  queryKey: ['night-od', 'officers'],
  queryFn: async () => { const r = await supabase.from('officers').select('id,full_name,rank,user_id').eq('employment_status', 'Active').order('full_name').order('id').range(0, 999); if (r.error) throw r.error; return r.data; },
});

export async function assignNightOd(officer: string, date: string, notes: string) { const r = await supabase.rpc('night_od_assign', { _officer: officer, _date: date, _notes: notes }); if (r.error) throw r.error; }
export async function removeNightOd(id: string) { const r = await supabase.rpc('night_od_remove', { _id: id }); if (r.error) throw r.error; }
export async function submitNightOd(roster: string, payload: { platoons: PlatoonCount[]; sick_call_response: string; incidents: string; incident_response: string; remarks: string }) { const r = await supabase.rpc('night_od_submit', { _roster: roster, _payload: payload }); if (r.error) throw r.error; }
export function refreshNightOd(qc: QueryClient) { return Promise.all([qc.invalidateQueries({ queryKey: ['night-od'] }), qc.invalidateQueries({ queryKey: ['notifications'] })]); }
