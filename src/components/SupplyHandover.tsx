import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Database } from '@/integrations/supabase/types';
import { pickupCodeOptions, refreshCommand, sendPickupCode, supplyHandover } from '@/lib/command';
import { policeRankOptions } from '@/lib/police-ranks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Supply = Database['public']['Tables']['supply_requests']['Row'];
const RANKS = [...policeRankOptions(), { value: 'Civilian staff', label: 'Civilian staff' }];

function message(e: unknown) {
  return e instanceof Error ? e.message : String((e as { message?: string }).message ?? 'Action failed');
}

/** The requester's own one-time code; Logistics accounts never receive it. */
export function PickupCode({ id }: { id: string }) {
  const q = useQuery(pickupCodeOptions(id));
  if (!q.data) return null;
  return (
    <p className="w-full rounded-md border bg-muted px-3 py-2 text-sm">
      Your pickup code: <strong className="font-mono text-base tracking-widest">{q.data}</strong>
      <span className="block text-xs text-muted-foreground">Give this code to the Logistics officer when you collect your items.</span>
    </p>
  );
}

/** Logistics desk pop-up: the receiver's details, pickup code and signed confirmation. */
export function SupplyHandoverDialog({ request, onClose }: { request: Supply | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function close() { setError(''); onClose(); }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!request) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const result = await supplyHandover(request.id, {
        receiver_name: String(f.get('receiver_name') ?? ''),
        receiver_rank: String(f.get('receiver_rank') ?? ''),
        receiver_position: String(f.get('receiver_position') ?? ''),
        receiver_contact: String(f.get('receiver_contact') ?? ''),
        code: String(f.get('code') ?? ''),
        acknowledged: f.get('acknowledged') === 'on',
      });
      if (!result.ok) { setError(result.error ?? 'Handover could not be completed'); return; }
      await refreshCommand(qc);
      toast.success('Items handed over and stock updated');
      close();
    } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }

  async function resend() {
    if (!request) return;
    setBusy(true); setError('');
    try { await sendPickupCode(request.id); toast.success("A new pickup code was sent to the requester's account"); }
    catch (err) { setError(message(err)); } finally { setBusy(false); }
  }

  return (
    <Dialog open={!!request} onOpenChange={o => { if (!o) close(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Hand over items</DialogTitle>
          <DialogDescription>
            {request ? `${request.request_number} · ${request.quantity} ${request.unit} · ${request.item_name} · requested by ${request.requested_by_name}` : ''}
          </DialogDescription>
        </DialogHeader>
        {request && (
          <form key={request.id} onSubmit={submit} className="space-y-3">
            <div>
              <Label htmlFor="receiver-name">Receiver name</Label>
              <Input id="receiver-name" name="receiver_name" required defaultValue={request.requested_by_name ?? ''} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="receiver-rank">Rank</Label>
                <select id="receiver-rank" name="receiver_rank" required defaultValue="" className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="" disabled>Choose rank</option>
                  {RANKS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor="receiver-position">Position</Label>
                <Input id="receiver-position" name="receiver_position" required />
              </div>
            </div>
            <div>
              <Label htmlFor="receiver-contact">Contact number</Label>
              <Input id="receiver-contact" name="receiver_contact" type="tel" required />
            </div>
            <div>
              <Label htmlFor="pickup-code">Pickup code</Label>
              <Input id="pickup-code" name="code" required inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" title="The 6-digit code sent to the requester's account" className="font-mono tracking-widest" />
              <p className="mt-1 text-xs text-muted-foreground">The 6-digit code sent to the requester's account. The receiver reads it from their notifications or their request.</p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="acknowledged" required className="mt-1" />
              <span>The receiver confirms they have received these items in good order and signs for them.</span>
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={resend}>Send new code</Button>
              <Button disabled={busy}>Confirm handover</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
