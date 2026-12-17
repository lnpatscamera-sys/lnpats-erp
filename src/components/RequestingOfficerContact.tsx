import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function RequestingOfficerContact() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const contact = useQuery({
    queryKey: ['requesting-officer-contact', userId],
    enabled: !!userId,
    queryFn: async () => {
      if (!userId) return null;
      const result = await supabase.from('officers').select('phone').eq('user_id', userId).maybeSingle();
      if (result.error) throw result.error;
      return result.data?.phone?.trim() || null;
    },
  });
  const message = contact.isError
    ? 'Contact could not be loaded. Close and reopen the form to try again.'
    : contact.isLoading && userId
      ? 'Loading your contact…'
      : contact.data
        ? 'Filled automatically from your HR personnel record.'
        : 'No contact number recorded. Ask HR to update your personnel record.';
  return <div className="space-y-1">
    <Label htmlFor="requesting-officer-contact">Requesting officer contact</Label>
    <Input id="requesting-officer-contact" type="tel" value={contact.data ?? ''} readOnly aria-describedby="requesting-officer-contact-help" />
    <p id="requesting-officer-contact-help" className="text-xs text-muted-foreground" role="status">{message}</p>
  </div>;
}