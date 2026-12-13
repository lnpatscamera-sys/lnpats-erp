import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { handoverPost } from '@/lib/enrollment.functions';
import { refreshHR, type Employee } from '@/lib/hr';

const REASONS = ['Resigned', 'Transferred', 'Retired', 'Terminated', 'Deceased'] as const;

export function PostHandover({ from, employees, onClose }: { from: Employee; employees: Employee[]; onClose: () => void }) {
  const run = useServerFn(handoverPost);
  const qc = useQueryClient();
  const [to, setTo] = useState('');
  const [reason, setReason] = useState<(typeof REASONS)[number]>('Resigned');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState<{ lnpId: string; password: string } | null>(null);
  const candidates = employees.filter(e => e.id !== from.id && !e.archived_at && e.employment_status === 'Active');

  const submit = async () => {
    setBusy(true);
    try {
      const r = await run({ data: { fromOfficerId: from.id, toOfficerId: to, reason, note } });
      await refreshHR(qc);
      if (r.password) { setFallback({ lnpId: r.lnpId, password: r.password }); toast.warning('Post handed over, but the email could not be sent'); }
      else { toast.success('Post handed over and login details emailed'); onClose(); }
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Hand over post</DialogTitle></DialogHeader>
        {fallback ? (
          <div className="space-y-2 text-sm">
            <p>Give these details to the incoming officer privately. They must change the password at first sign-in.</p>
            <p>Username: <b>{fallback.lnpId}</b></p><p>Temporary password: <b>{fallback.password}</b></p>
            <Button onClick={onClose}>Done</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm"><b>{from.full_name}</b> — {from.position || 'No position'}. Their record and history are kept; their sign-in is switched off.</p>
            <div><Label htmlFor="ho-reason">Reason for leaving the post</Label>
              <select id="ho-reason" value={reason} onChange={e => setReason(e.target.value as (typeof REASONS)[number])} className="h-9 w-full border rounded-md px-2 bg-background">
                {REASONS.map(r => <option key={r}>{r}</option>)}
              </select></div>
            <div><Label htmlFor="ho-to">Incoming officer</Label>
              <select id="ho-to" value={to} onChange={e => setTo(e.target.value)} className="h-9 w-full border rounded-md px-2 bg-background">
                <option value="">Select officer</option>
                {candidates.map(e => <option key={e.id} value={e.id}>{e.full_name} — {e.service_number}{e.email ? '' : ' (no email)'}</option>)}
              </select></div>
            <div><Label htmlFor="ho-note">Note</Label><Textarea id="ho-note" rows={2} value={note} onChange={e => setNote(e.target.value)} /></div>
            <p className="text-xs text-muted-foreground">The incoming officer gets the same post, section and reporting line, and a temporary password by email that must be changed at first sign-in.</p>
            <Button disabled={busy || !to} onClick={submit}>{busy ? 'Handing over…' : 'Hand over & send login'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
