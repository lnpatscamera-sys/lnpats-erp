import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components';
import type { TemplateEntry } from './registry';

type Props = { name?: string; ticketNumber?: string; subject?: string; headline?: string; status?: string; note?: string; by?: string; url?: string };

function TicketUpdateEmail({ name, ticketNumber, subject, headline, status, note, by, url }: Props) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{`ICT Ticket ${ticketNumber ?? ''}: ${headline ?? 'updated'}`}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Arial, sans-serif' }}>
        <Container style={{ padding: '24px', maxWidth: '560px' }}>
          <Heading style={{ color: '#14213d' }}>ICT Ticket {ticketNumber}</Heading>
          <Text>Dear {name ?? 'Officer'},</Text>
          <Text>There is an update on your ICT support request{subject ? `: ${subject}` : ''}.</Text>
          <Text style={{ background: '#f4f1e6', padding: '12px 16px', borderRadius: '6px' }}>
            <strong>{headline ?? 'Ticket updated'}</strong><br />
            {status ? <>Current status: <strong>{status}</strong><br /></> : null}
            {by ? <>By: {by}<br /></> : null}
            {note ? <>{note}</> : null}
          </Text>
          {url && <Button href={url} style={{ backgroundColor: '#14213d', color: '#ffffff', padding: '10px 18px', borderRadius: '6px' }}>Open My ICT Tickets</Button>}
          <Text>ICT Section, Liberia National Police Academy and Training School</Text>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: TicketUpdateEmail,
  subject: (d: Record<string, any>) => `ICT Ticket ${d['ticketNumber'] ?? ''}: ${d['headline'] ?? 'updated'}`,
  displayName: 'ICT ticket update',
  previewData: { name: 'John Doe', ticketNumber: 'ICT-2027-001', subject: 'Printer not working', headline: 'Assigned to Sgt. John Doe', status: 'Assigned', note: '', by: 'ICT Section', url: 'https://lnpats-erp.lovable.app/my-ict-tickets' },
} satisfies TemplateEntry;
