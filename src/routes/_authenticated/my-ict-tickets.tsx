import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@/components/AppShell';
import { TicketList } from '@/components/TicketList';
import { phaseHead } from '@/lib/phase2';

export const Route = createFileRoute('/_authenticated/my-ict-tickets')({
  head: () => phaseHead('My ICT Tickets', 'Submit ICT support requests and follow their progress, updates and resolution.'),
  component: MyTicketsPage,
});

function MyTicketsPage() {
  return (
    <div>
      <PageHeader title="My ICT Tickets" subtitle="Tickets you submitted - status refreshes automatically" />
      <TicketList scope="mine" />
    </div>
  );
}
