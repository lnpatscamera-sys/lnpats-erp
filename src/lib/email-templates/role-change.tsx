import { Body, Button, Container, Head, Heading, Html, Preview, Text } from '@react-email/components';
import type { TemplateEntry } from './registry';

type Props = { name?: string; previous?: string; next?: string; effective?: string; loginUrl?: string };

function RoleChangeEmail({ name, previous, next, effective, loginUrl }: Props) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Your LNPATS ERP role has been updated</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Arial, sans-serif' }}>
        <Container style={{ padding: '24px', maxWidth: '560px' }}>
          <Heading style={{ color: '#14213d' }}>Your role has been updated</Heading>
          <Text>Dear {name ?? 'Officer'},</Text>
          <Text>The Human Resources Section has changed your role on the LNPATS ERP system.</Text>
          <Text style={{ background: '#f4f1e6', padding: '12px 16px', borderRadius: '6px' }}>
            Previous role: <strong>{previous}</strong><br />
            New role: <strong>{next}</strong><br />
            Effective: <strong>{effective}</strong>
          </Text>
          <Text>Your username, password and personnel profile stay the same. Your dashboard and menus now follow the new role.</Text>
          {loginUrl && <Button href={loginUrl} style={{ backgroundColor: '#14213d', color: '#ffffff', padding: '10px 18px', borderRadius: '6px' }}>Open LNPATS ERP</Button>}
          <Text>Liberia National Police Academy and Training School</Text>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: RoleChangeEmail,
  subject: 'Your LNPATS ERP role has been updated',
  displayName: 'Role changed',
  previewData: { name: 'John Doe', previous: 'ICT Officer', next: 'Storekeeper', effective: 'December 15, 2026', loginUrl: 'https://lnpats-erp.lovable.app/auth' },
} satisfies TemplateEntry;
