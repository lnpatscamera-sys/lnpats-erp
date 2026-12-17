import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { ROLE_LABELS, type AppRole } from './auth';

export const ROLE_CHANGE_TYPES = ['Role Assignment', 'Role Change', 'Promotion', 'Transfer', 'Demotion'] as const;
/** Mirrors role_change_protected / role_change_sensitive in the database. */
export const PROTECTED_ROLES: readonly AppRole[] = ['system_admin', 'commandant'];
export const SENSITIVE_ROLES: readonly AppRole[] = ['hr_admin', 'hr_officer', 'finance_officer', 'finance_admin', 'auditor', 'procurement_admin', 'ict_admin', 'dc_admin', 'dc_academy', 'assistant_commissioner', 'deputy_commandant'];
export const HR_ROLES: readonly AppRole[] = ['hr_admin', 'hr_officer'];
export const ROLE_APPROVERS: readonly AppRole[] = ['commandant'];

export const LEVEL_NAMES = ['Super Administrator', 'Commandant', 'Deputy Commandant', 'Director', 'Section Head', 'Functional Officer', 'Officer'] as const;
const LEVELS: Partial<Record<AppRole, number>> = {
  system_admin: 0, commandant: 1, deputy_commandant: 2, dc_admin: 3, dc_academy: 3, assistant_commissioner: 3,
  section_head: 4, chief_instructor: 4, hr_admin: 4, finance_admin: 4, procurement_admin: 4, ict_admin: 4, officer: 6,
};
export function roleLevel(role: AppRole) { return LEVELS[role] ?? 5; }
export function levelName(role: AppRole) { return LEVEL_NAMES[roleLevel(role)] ?? 'Officer'; }
/** The most senior role an account holds; drives the dashboard title and profile. */
export function primaryRole(roles: readonly AppRole[]): AppRole {
  return [...roles].sort((a, b) => roleLevel(a) - roleLevel(b))[0] ?? 'officer';
}
export function roleNames(roles: readonly AppRole[]) {
  const named = roles.filter(r => r !== 'officer');
  return named.length ? named.map(r => ROLE_LABELS[r]).join(', ') : 'Officer';
}

export type RoleChangeRoute = 'denied' | 'approval' | 'apply';
/** What happens when HR saves a change: applied at once, sent for approval, or refused. */
export function roleChangeRoute(actor: readonly AppRole[], current: readonly AppRole[], next: AppRole): RoleChangeRoute {
  const admin = actor.includes('system_admin');
  if (!admin && !actor.some(r => HR_ROLES.includes(r))) return 'denied';
  if (admin) return 'apply';
  if (PROTECTED_ROLES.includes(next) || current.some(r => PROTECTED_ROLES.includes(r))) return 'denied';
  return SENSITIVE_ROLES.includes(next) ? 'approval' : 'apply';
}

const COMMAND: AppRole[] = ['commandant', 'deputy_commandant', 'dc_admin', 'dc_academy', 'assistant_commissioner'];
const TOP: AppRole[] = ['commandant', 'deputy_commandant', 'dc_admin'];
const STORES: AppRole[] = ['storekeeper', 'procurement_officer', 'procurement_admin', 'auditor', 'finance_admin', ...TOP];
/** Menu areas and the roles that open them. 'all' is every staff role; System Administrator opens everything. */
export const MODULES: { path: string; label: string; roles: readonly AppRole[] | 'all' }[] = [
  { path: '/dashboard', label: 'Dashboard', roles: 'all' },
  { path: '/organization', label: 'Organization', roles: 'all' },
  { path: '/officers', label: 'Officers', roles: ['hr_admin', 'hr_officer', 'ict_admin', 'section_head', ...COMMAND] },
  { path: '/training', label: 'Training', roles: ['instructor', 'chief_instructor', 'dc_academy', 'assistant_commissioner', 'commandant', 'deputy_commandant'] },
  { path: '/finance', label: 'Finance', roles: ['finance_officer', 'finance_admin', 'auditor', 'section_head', 'procurement_officer', ...TOP] },
  { path: '/procurement', label: 'Procurement', roles: ['procurement_officer', 'procurement_admin', 'finance_officer', 'finance_admin', 'auditor', 'section_head', 'storekeeper', 'ict_admin', ...TOP] },
  { path: '/hr', label: 'Human Resources', roles: ['hr_admin', 'hr_officer', ...TOP] },
  { path: '/role-management', label: 'Role Management', roles: ['hr_admin', 'hr_officer', 'commandant'] },
  { path: '/ict', label: 'ICT Helpdesk', roles: 'all' },
  { path: '/my-ict-tickets', label: 'My ICT Tickets', roles: 'all' },
  { path: '/command', label: 'Command & Daily Reports', roles: 'all' },
  { path: '/night-od', label: 'Night OD Report', roles: 'all' },
  { path: '/facilities', label: 'Facility Management', roles: 'all' },
  { path: '/security', label: 'Internal Security (ISS)', roles: ['iss_officer', ...TOP] },
  { path: '/notifications', label: 'Notification Center', roles: 'all' },
  { path: '/leave', label: 'Leave', roles: 'all' },
  { path: '/supplies', label: 'Supply Requests', roles: 'all' },
  { path: '/inventory', label: 'Inventory Items', roles: STORES },
  { path: '/registry', label: 'Registry', roles: ['registry_officer', 'ict_admin', 'section_head', 'hr_admin', 'hr_officer', ...COMMAND] },
  { path: '/documents', label: 'Documents', roles: 'all' },
  { path: '/search', label: 'Global Search', roles: 'all' },
  { path: '/stock-movements', label: 'Stock Movements', roles: STORES },
  { path: '/command-inventory', label: 'Command Inventory', roles: ['commandant', 'dc_admin', 'storekeeper'] },
  { path: '/equipment-requests', label: 'Equipment Requests', roles: STORES },
  { path: '/receipts', label: 'Store Receipts', roles: STORES },
  { path: '/issues', label: 'Store Issues', roles: STORES },
  { path: '/suppliers', label: 'Suppliers', roles: STORES },
  { path: '/assets', label: 'Assets', roles: [...STORES, 'ict_admin', 'ict_officer', 'facility_manager'] },
  { path: '/vehicle-bookings', label: 'Vehicle Bookings', roles: STORES },
  { path: '/audit', label: 'Audit Log', roles: ['auditor', 'finance_admin', 'procurement_admin', 'dc_academy', ...TOP] },
  { path: '/admin/users', label: 'Users & Roles', roles: [] },
  { path: '/admin/letterhead', label: 'Report Letterhead', roles: [] },
  { path: '/manual', label: 'User Manual', roles: 'all' },
];
/** True when any of the account's roles opens the area holding this path; unlisted paths stay open. */
export function canOpenModule(roles: readonly AppRole[], path: string) {
  const clean = path.replace(/\/$/, '');
  const m = MODULES.find(x => clean === x.path || clean.startsWith(`${x.path}/`));
  if (!m || m.roles === 'all' || roles.includes('system_admin')) return true;
  const allowed = m.roles;
  return roles.some(r => allowed.includes(r));
}
export function roleMenus(role: AppRole) { return MODULES.filter(m => canOpenModule([role], m.path)).map(m => m.label); }

export type DirectoryRow = { id: string; full_name: string; service_number: string | null; rank: string | null; position: string | null; department: string | null; section: string | null; section_id: string | null; supervisor: string | null; status: string | null; has_account: boolean; roles: AppRole[] };
export type HistoryRow = { id: string; officer_id: string; officer: string; service_number: string | null; rank: string | null; department: string | null; old_roles: AppRole[]; new_role: AppRole; change_type: string; old_section: string | null; new_section: string | null; effective_date: string; reason: string; authorized_by: string; remarks: string | null; status: string; changed_by: string; changed_by_name: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null; applied_at: string | null; created_at: string };

export const roleDirectoryOptions = queryOptions({
  queryKey: ['role-directory'],
  queryFn: async () => { const r = await supabase.rpc('role_directory'); if (r.error) throw r.error; return (r.data ?? []) as unknown as DirectoryRow[]; },
});
export const roleHistoryOptions = (officer?: string) => queryOptions({
  queryKey: ['role-history', officer ?? 'all'],
  queryFn: async () => { const r = await supabase.rpc('role_history_list', officer ? { _officer: officer } : {}); if (r.error) throw r.error; return (r.data ?? []) as unknown as HistoryRow[]; },
});
