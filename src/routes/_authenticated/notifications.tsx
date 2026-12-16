import { createFileRoute, Link } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { liberiaDateTime } from '@/lib/time';
import { useAuth } from '@/lib/auth';
import { notificationDestination } from '@/lib/notification-navigation';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
const options = queryOptions({ queryKey: ['notification-center'], queryFn: async()=>{const rows=[];for(let offset=0;;offset+=1000){const r=await supabase.from('notifications').select('*').order('created_at',{ascending:false}).order('id').range(offset,offset+999);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<1000)return rows;}} });
export const Route=createFileRoute('/_authenticated/notifications')({head:()=>({meta:[{title:'Notification Center — LNPATS ERP'},{name:'description',content:'LNPATS report reminders, overdue notices and supply workflow notifications.'},{property:'og:title',content:'Notification Center — LNPATS ERP'},{property:'og:description',content:'Report and supply alerts for LNPATS personnel.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'}]}),loader:({context})=>context.queryClient.ensureQueryData(options),component:NotificationsPage});
function NotificationsPage() {
  const { data } = useSuspenseQuery(options);
  const { roles } = useAuth();
  const qc = useQueryClient();
  const [unread, setUnread] = useState(false);
  const [detail, setDetail] = useState<(typeof data)[number] | null>(null);
  async function mark(id: string) {
    const r = await supabase.from('notifications').update({ read: true }).eq('id', id);
    if (r.error) { toast.error(r.error.message); return; }
    await Promise.all([qc.invalidateQueries({ queryKey: ['notification-center'] }), qc.invalidateQueries({ queryKey: ['notifications'] })]);
  }
  return <div>
    <PageHeader title="Notification Center" actions={<Button variant={unread ? 'default' : 'outline'} onClick={() => setUnread(v => !v)}>Unread only</Button>} />
    <div className="divide-y">{data.filter(n => !unread || !n.read).map(n => {
      const to = notificationDestination(n, roles);
      const content = <><h2 className="font-semibold text-sm">{n.title}</h2><p className="text-sm text-muted-foreground">{n.body}</p><time className="text-xs text-muted-foreground">{liberiaDateTime(n.created_at)}</time><span className="block text-xs text-primary mt-2">{to ? 'Open related work area →' : 'View notification →'}</span></>;
      const clickStyle = 'min-w-0 flex-1 block text-left rounded-md p-2 hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';
      return <article key={n.id} className={`py-4 flex items-start gap-3 ${n.read ? '' : 'border-l-2 border-gold pl-3'}`}>
        {to ? <Link to={to} className={clickStyle}>{content}</Link> : <button type="button" className={clickStyle} onClick={() => setDetail(n)}>{content}</button>}
        {!n.read && <Button className="shrink-0" size="sm" variant="outline" onClick={() => mark(n.id)}>Mark read</Button>}
      </article>;
    })}{!data.length && <p className="text-muted-foreground">No notifications.</p>}</div>
    <Dialog open={!!detail} onOpenChange={open => { if (!open) setDetail(null); }}><DialogContent><DialogHeader><DialogTitle>{detail?.title}</DialogTitle><DialogDescription className="whitespace-pre-wrap">{detail?.body || 'No additional message.'}</DialogDescription></DialogHeader><p className="text-xs text-muted-foreground">{detail && liberiaDateTime(detail.created_at)}</p><p className="text-sm text-muted-foreground">No related work area is available for this notification with your current access.</p></DialogContent></Dialog>
  </div>;
}