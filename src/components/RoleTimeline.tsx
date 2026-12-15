import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLE_LABELS } from '@/lib/auth';
import { levelName, primaryRole, roleDirectoryOptions, roleHistoryOptions, roleNames } from '@/lib/role-management';
import { liberiaDateOnly } from '@/lib/time';

/** Current role, permission level and the full role history of one officer (HR and Commandant only). */
export function RoleTimeline({ officerId }: { officerId: string }) {
  const dir = useQuery(roleDirectoryOptions);
  const hist = useQuery(roleHistoryOptions(officerId));
  const o = dir.data?.find(x => x.id === officerId);
  if (dir.error || hist.error || !o) return null;
  const applied = (hist.data ?? []).filter(h => h.status === 'applied');
  const item = (l: string, v: string | null | undefined) => <div><div className="text-xs text-muted-foreground">{l}</div><div>{v || '—'}</div></div>;
  return (
    <Card className="no-print mt-4">
      <CardHeader><CardTitle className="text-base">Role and access</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid sm:grid-cols-3 gap-x-6 gap-y-3">
          {item('Current role', o.has_account ? roleNames(o.roles) : 'No staff account')}
          {item('Permission level', o.has_account ? levelName(primaryRole(o.roles)) : null)}
          {item('Department', o.department)}
          {item('Date assigned', applied[0] ? liberiaDateOnly(applied[0].effective_date) : null)}
          {item('Reporting supervisor', o.supervisor)}
          {item('Previous roles', [...new Set(applied.flatMap(h => h.old_roles).filter(r => r !== 'officer' && !o.roles.includes(r)))].map(r => ROLE_LABELS[r]).join(', '))}
        </div>
        <div>
          <h3 className="font-medium mb-2">Role history</h3>
          {applied.length === 0 && <p className="text-muted-foreground">No role changes recorded yet.</p>}
          <ol className="border-l pl-4 space-y-3">
            {applied.map(h => (
              <li key={h.id}>
                <div className="font-medium">{roleNames(h.old_roles)} → {ROLE_LABELS[h.new_role]} <span className="text-muted-foreground font-normal">· {h.change_type}</span></div>
                <div className="text-xs text-muted-foreground">Effective {liberiaDateOnly(h.effective_date)} · by {h.changed_by_name ?? 'HR'}{h.decided_by_name ? ` · approved by ${h.decided_by_name}` : ''} · authorized by {h.authorized_by}</div>
                <div className="text-xs">{h.reason}</div>
              </li>
            ))}
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}
