import { useMemo, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader, StatusBadge } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ROLE_LABELS, useAuth, type AppRole } from '@/lib/auth';
import { phaseHead } from '@/lib/phase2';
import { exportExcel, exportPdf } from '@/lib/export';
import { liberiaDate, liberiaDateOnly, liberiaDateTime } from '@/lib/time';
import { sendRoleChangeEmail } from '@/lib/role-management.functions';
import { HR_ROLES, ROLE_APPROVERS, ROLE_CHANGE_TYPES, levelName, primaryRole, roleChangeRoute, roleDirectoryOptions, roleHistoryOptions, roleMenus, roleNames, type DirectoryRow, type HistoryRow } from '@/lib/role-management';

export const Route = createFileRoute('/_authenticated/role-management')({
  head: () => phaseHead('Role Management', 'Change an officer\'s role on the same account, with approvals, history and reports.'),
  component: RoleManagementPage,
});

const SELECT = 'h-9 w-full border rounded-md px-2 bg-background text-sm';
const ALL_ROLES = Object.keys(ROLE_LABELS) as AppRole[];
type Draft = { role: AppRole | ''; type: string; effective: string; reason: string; authorizedBy: string; remarks: string; section: string };

function RoleManagementPage() {
  const { roles, hasAny, session } = useAuth();
  const qc = useQueryClient();
  const email = useServerFn(sendRoleChangeEmail);
  const isHR = hasAny([...HR_ROLES]);
  const isApprover = hasAny([...ROLE_APPROVERS]);
  const allowed = isHR || isApprover;
  const dir = useQuery({ ...roleDirectoryOptions, enabled: allowed });
  const hist = useQuery({ ...roleHistoryOptions(), enabled: allowed });
  const sections = useQuery({ queryKey: ['role-sections'], enabled: isHR, queryFn: async () => (await supabase.from('sections').select('id,name').order('name')).data ?? [] });

  const [q, setQ] = useState('');
  const [target, setTarget] = useState<DirectoryRow | null>(null);
  const [view, setView] = useState<DirectoryRow | null>(null);
  const [draft, setDraft] = useState<Draft>({ role: '', type: 'Role Change', effective: liberiaDate(), reason: '', authorizedBy: '', remarks: '', section: '' });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hf, setHf] = useState({ from: '', to: '', officer: '', department: '', role: '' });
  const [report, setReport] = useState('staff');

  const officers = dir.data ?? [];
  const history = hist.data ?? [];
  const departments = useMemo(() => [...new Set(officers.map(o => o.department).filter((d): d is string => !!d))].sort(), [officers]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return officers;
    return officers.filter(o => [o.full_name, o.service_number, o.department, o.rank, roleNames(o.roles)].some(v => (v ?? '').toLowerCase().includes(t)));
  }, [officers, q]);
  const filteredHistory = useMemo(() => history.filter(h =>
    (!hf.from || h.effective_date >= hf.from) && (!hf.to || h.effective_date <= hf.to) &&
    (!hf.officer || h.officer.toLowerCase().includes(hf.officer.toLowerCase())) &&
    (!hf.department || h.department === hf.department) &&
    (!hf.role || h.new_role === hf.role || h.old_roles.includes(hf.role as AppRole))), [history, hf]);
  const pending = history.filter(h => h.status === 'pending');

  if (!allowed) return <div role="alert"><PageHeader title="Access Denied" /><p className="text-muted-foreground">Only Human Resource and the Commandant can open Role Management.</p></div>;
  if (dir.isLoading || hist.isLoading) return <p className="text-sm text-muted-foreground">Loading roles…</p>;
  if (dir.error || hist.error) return <p className="text-sm text-destructive">Roles could not be loaded. Please try again.</p>;

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['role-directory'] }); void qc.invalidateQueries({ queryKey: ['role-history'] }); };
  const open = (o: DirectoryRow) => { setTarget(o); setConfirming(false); setDraft({ role: '', type: 'Role Change', effective: liberiaDate(), reason: '', authorizedBy: '', remarks: '', section: '' }); };
  const route = target && draft.role ? roleChangeRoute(roles, target.roles, draft.role) : null;

  async function save() {
    if (!target || !draft.role) return;
    setBusy(true);
    const r = await supabase.rpc('hr_change_role', { _officer: target.id, _role: draft.role, _type: draft.type, _effective: draft.effective, _reason: draft.reason, _authorized_by: draft.authorizedBy, _remarks: draft.remarks, _section: (draft.section || null) as unknown as string });
    setBusy(false);
    if (r.error) { toast.error(r.error.message); return; }
    const res = r.data as { id: string; status: string };
    setTarget(null); refresh();
    if (res.status === 'pending') { toast.success('Sent to the Commandant for approval'); return; }
    toast.success('Role changed. The officer has been notified.');
    void email({ data: { id: res.id } }).catch(() => {});
  }
  async function decide(h: HistoryRow, approve: boolean) {
    const note = approve ? '' : window.prompt('Reason for rejection');
    if (note === null || (!approve && !note.trim())) return;
    setBusy(true);
    const r = await supabase.rpc('decide_role_change', { _id: h.id, _approve: approve, _note: note });
    setBusy(false);
    if (r.error) { toast.error(r.error.message); return; }
    toast.success(approve ? 'Role change approved and applied' : 'Role change rejected');
    refresh();
    if (approve) void email({ data: { id: h.id } }).catch(() => {});
  }
  async function cancel(h: HistoryRow) {
    setBusy(true);
    const r = await supabase.rpc('cancel_role_change', { _id: h.id });
    setBusy(false);
    if (r.error) toast.error(r.error.message); else { toast.success('Request cancelled'); refresh(); }
  }

  const historyRows = (rows: HistoryRow[]) => rows.map(h => ({ Officer: h.officer, 'Service No.': h.service_number ?? '', Department: h.department ?? '', 'Previous role': roleNames(h.old_roles), 'New role': ROLE_LABELS[h.new_role], Type: h.change_type, 'Change date': liberiaDateTime(h.created_at), 'Effective date': liberiaDateOnly(h.effective_date), Reason: h.reason, 'Authorized by': h.authorized_by, 'Changed by': h.changed_by_name ?? '', 'Approved by': h.decided_by_name ?? '', Status: h.status }));
  const applied = history.filter(h => h.status === 'applied');
  const REPORTS: Record<string, { title: string; rows: Record<string, unknown>[] }> = {
    staff: { title: 'Current Staff by Role', rows: officers.filter(o => o.has_account).map(o => ({ Officer: o.full_name, 'Service No.': o.service_number ?? '', Rank: o.rank ?? '', Department: o.department ?? '', Role: roleNames(o.roles), 'Permission level': levelName(primaryRole(o.roles)), Status: o.status ?? '' })) },
    history: { title: 'Role Change History', rows: historyRows(applied) },
    distribution: { title: 'Department Role Distribution', rows: Object.entries(officers.filter(o => o.has_account).reduce<Record<string, number>>((m, o) => { const k = `${o.department ?? 'No department'}|${ROLE_LABELS[primaryRole(o.roles)]}`; m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort().map(([k, n]) => ({ Department: k.split('|')[0] ?? '', Role: k.split('|')[1] ?? '', Staff: n })) },
    promotion: { title: 'Promotion Report', rows: historyRows(applied.filter(h => h.change_type === 'Promotion')) },
    transfer: { title: 'Transfer Report', rows: historyRows(applied.filter(h => h.change_type === 'Transfer')).map((r, i) => ({ ...r, 'From section': applied.filter(h => h.change_type === 'Transfer')[i]?.old_section ?? '', 'To section': applied.filter(h => h.change_type === 'Transfer')[i]?.new_section ?? '' })) },
    permissions: { title: 'Permission Assignment Report', rows: ALL_ROLES.map(r => ({ Role: ROLE_LABELS[r], 'Permission level': levelName(r), 'Menus opened': roleMenus(r).join(', ') })) },
  };
  const active = REPORTS[report] ?? REPORTS['staff']!;
  const table = (rows: Record<string, unknown>[], empty: string) => rows.length === 0 ? <p className="text-sm text-muted-foreground py-3">{empty}</p> : (
    <div className="overflow-x-auto border rounded-md"><table className="w-full text-sm">
      <thead className="bg-muted/50 text-left"><tr>{Object.keys(rows[0] ?? {}).map(k => <th key={k} className="px-3 py-2 font-medium whitespace-nowrap">{k}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t align-top">{Object.values(r).map((v, j) => <td key={j} className="px-3 py-2">{String(v ?? '')}</td>)}</tr>)}</tbody>
    </table></div>);
  const exports = (title: string, rows: Record<string, unknown>[]) => <div className="no-print flex flex-wrap gap-2">
    <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => void exportPdf(title, rows)}>PDF</Button>
    <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => void exportExcel(title, rows)}>Excel</Button>
    <Button variant="outline" size="sm" onClick={() => window.print()}>Print</Button>
  </div>;

  return (
    <div>
      <PageHeader title="Role Management" subtitle="One account, one active role. Changes apply to the same login and personnel profile." />
      <Tabs defaultValue={isHR ? 'officers' : 'approvals'} className="min-w-0">
        <TabsList className="no-print mb-5 flex-wrap h-auto">
          {isHR && <TabsTrigger value="officers">Officers</TabsTrigger>}
          <TabsTrigger value="approvals">Approvals{pending.length ? ` (${pending.length})` : ''}</TabsTrigger>
          <TabsTrigger value="history">Role History</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>

        {isHR && <TabsContent value="officers" className="space-y-3">
          <Input aria-label="Search officers" placeholder="Search by name, service number, department, rank or role" value={q} onChange={e => setQ(e.target.value)} className="max-w-xl" />
          <div className="overflow-x-auto border rounded-md"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-left"><tr>{['Officer name', 'Service number', 'Current rank', 'Current department', 'Current role', 'Status', 'Actions'].map(h => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{shown.map(o => <tr key={o.id} className="border-t">
              <td className="px-3 py-2 font-medium">{o.full_name}</td><td className="px-3 py-2">{o.service_number}</td><td className="px-3 py-2">{o.rank}</td><td className="px-3 py-2">{o.department ?? '—'}</td>
              <td className="px-3 py-2">{o.has_account ? roleNames(o.roles) : <span className="text-muted-foreground">No staff account</span>}</td>
              <td className="px-3 py-2"><StatusBadge value={o.status ?? '—'} /></td>
              <td className="px-3 py-2 whitespace-nowrap"><Button size="sm" variant="ghost" onClick={() => setView(o)}>View</Button>
                <Button size="sm" variant="outline" disabled={!o.has_account} onClick={() => open(o)}>Change Role</Button></td>
            </tr>)}</tbody>
          </table></div>
          {shown.length === 0 && <p className="text-sm text-muted-foreground">No officers match this search.</p>}
        </TabsContent>}

        <TabsContent value="approvals">
          <div className="divide-y">{pending.map(h => <div key={h.id} className="py-3 flex flex-wrap gap-3 justify-between items-start">
            <div className="min-w-0 text-sm">
              <p className="font-medium">{h.officer} <span className="text-muted-foreground">({h.rank})</span></p>
              <p>{roleNames(h.old_roles)} → <strong>{ROLE_LABELS[h.new_role]}</strong> · {h.change_type} · effective {liberiaDateOnly(h.effective_date)}</p>
              <p className="text-xs text-muted-foreground">Requested by {h.changed_by_name ?? 'HR'} · authorized by {h.authorized_by}</p>
              <p className="text-xs">{h.reason}</p>
            </div>
            <div className="flex gap-2 items-center flex-wrap"><Badge variant="secondary">Awaiting Commandant</Badge>
              {isApprover && h.changed_by !== session?.user.id && <><Button size="sm" disabled={busy} onClick={() => void decide(h, true)}>Approve</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(h, false)}>Reject</Button></>}
              {isHR && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel(h)}>Cancel</Button>}
            </div>
          </div>)}{pending.length === 0 && <p className="text-sm text-muted-foreground py-3">No role changes are awaiting approval.</p>}</div>
        </TabsContent>

        <TabsContent value="history" className="space-y-3">
          <div className="no-print grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div><Label htmlFor="rh-from">From</Label><Input id="rh-from" type="date" value={hf.from} onChange={e => setHf({ ...hf, from: e.target.value })} /></div>
            <div><Label htmlFor="rh-to">To</Label><Input id="rh-to" type="date" value={hf.to} onChange={e => setHf({ ...hf, to: e.target.value })} /></div>
            <div><Label htmlFor="rh-officer">Officer</Label><Input id="rh-officer" value={hf.officer} onChange={e => setHf({ ...hf, officer: e.target.value })} /></div>
            <div><Label htmlFor="rh-dept">Department</Label><select id="rh-dept" className={SELECT} value={hf.department} onChange={e => setHf({ ...hf, department: e.target.value })}><option value="">All</option>{departments.map(d => <option key={d}>{d}</option>)}</select></div>
            <div><Label htmlFor="rh-role">Role</Label><select id="rh-role" className={SELECT} value={hf.role} onChange={e => setHf({ ...hf, role: e.target.value })}><option value="">All</option>{ALL_ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
          </div>
          {exports('Role Change History', historyRows(filteredHistory))}
          {table(historyRows(filteredHistory), 'No role changes match these filters.')}
        </TabsContent>

        <TabsContent value="reports" className="space-y-3">
          <div className="no-print max-w-sm"><Label htmlFor="rm-report">Report</Label><select id="rm-report" className={SELECT} value={report} onChange={e => setReport(e.target.value)}>{Object.entries(REPORTS).map(([k, r]) => <option key={k} value={k}>{r.title}</option>)}</select></div>
          <h2 className="font-semibold text-lg">{active.title}</h2>
          {exports(active.title, active.rows)}
          {table(active.rows, 'Nothing to report yet.')}
        </TabsContent>
      </Tabs>

      <Dialog open={!!view} onOpenChange={o => !o && setView(null)}>
        <DialogContent>{view && <>
          <DialogHeader><DialogTitle>{view.rank} {view.full_name}</DialogTitle><DialogDescription>Service number {view.service_number}</DialogDescription></DialogHeader>
          <dl className="grid grid-cols-2 gap-3 text-sm">{([['Current role', view.has_account ? roleNames(view.roles) : 'No staff account'], ['Permission level', view.has_account ? levelName(primaryRole(view.roles)) : '—'], ['Department', view.department ?? '—'], ['Section', view.section ?? '—'], ['Position', view.position ?? '—'], ['Reporting supervisor', view.supervisor ?? '—']] as const).map(([l, v]) => <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd>{v}</dd></div>)}</dl>
          <div className="text-sm"><h3 className="font-medium mb-1">Role history</h3>{history.filter(h => h.officer_id === view.id && h.status === 'applied').map(h => <p key={h.id}>{liberiaDateOnly(h.effective_date)}: {roleNames(h.old_roles)} → {ROLE_LABELS[h.new_role]}</p>)}{!history.some(h => h.officer_id === view.id && h.status === 'applied') && <p className="text-muted-foreground">No role changes recorded yet.</p>}</div>
        </>}</DialogContent>
      </Dialog>

      <Dialog open={!!target} onOpenChange={o => !o && setTarget(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">{target && (confirming && draft.role ? <>
          <DialogHeader><DialogTitle>Confirm role change</DialogTitle>
            <DialogDescription>You are about to change {target.rank} {target.full_name} from {roleNames(target.roles)} to {ROLE_LABELS[draft.role]}. Existing permissions will be removed and new permissions will be assigned.{route === 'approval' ? ' This role is sensitive, so the change waits for the Commandant\'s approval.' : ''}</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setConfirming(false)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>Confirm</Button></DialogFooter>
        </> : <form onSubmit={e => { e.preventDefault(); setConfirming(true); }} className="space-y-3">
          <DialogHeader><DialogTitle>Change role</DialogTitle><DialogDescription>{target.rank} {target.full_name} · {target.service_number}</DialogDescription></DialogHeader>
          <div><Label htmlFor="cr-current">Current role</Label><Input id="cr-current" readOnly value={roleNames(target.roles)} /></div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><Label htmlFor="cr-new">New role</Label><select id="cr-new" required className={SELECT} value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value as AppRole })}><option value="">Select role</option>{ALL_ROLES.filter(r => roleChangeRoute(roles, target.roles, r) !== 'denied').map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
            <div><Label htmlFor="cr-type">Type of change</Label><select id="cr-type" className={SELECT} value={draft.type} onChange={e => setDraft({ ...draft, type: e.target.value })}>{ROLE_CHANGE_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><Label htmlFor="cr-date">Effective date</Label><Input id="cr-date" type="date" required max={liberiaDate()} value={draft.effective} onChange={e => setDraft({ ...draft, effective: e.target.value })} /></div>
            <div><Label htmlFor="cr-section">New section (optional)</Label><select id="cr-section" className={SELECT} value={draft.section} onChange={e => setDraft({ ...draft, section: e.target.value })}><option value="">Keep {target.section ?? 'current section'}</option>{(sections.data ?? []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          </div>
          <div><Label htmlFor="cr-reason">Reason for change</Label><Textarea id="cr-reason" required rows={2} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></div>
          <div><Label htmlFor="cr-auth">Authorized by</Label><Input id="cr-auth" required value={draft.authorizedBy} onChange={e => setDraft({ ...draft, authorizedBy: e.target.value })} /></div>
          <div><Label htmlFor="cr-remarks">Remarks</Label><Textarea id="cr-remarks" rows={2} value={draft.remarks} onChange={e => setDraft({ ...draft, remarks: e.target.value })} /></div>
          {route === 'approval' && <p className="text-xs text-muted-foreground">This role is sensitive and will wait for the Commandant's approval.</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setTarget(null)}>Cancel</Button><Button type="submit">Save Change</Button></DialogFooter>
        </form>)}</DialogContent>
      </Dialog>
    </div>
  );
}
