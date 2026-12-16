import { expect, it } from 'vitest';
import { notificationDestination } from '@/lib/notification-navigation';

const notice = (title: string, body: string | null = null, event_key: string | null = null) => ({ title, body, event_key });
it('opens daily report reviews, compilations and missing-report escalations in Command', () => {
  for (const title of ['Daily report escalation', 'Daily report awaiting review', 'Compiled report approved']) {
    expect(notificationDestination(notice(title), ['system_admin'])).toBe('/command');
  }
});
it('opens supply and equipment requests in Supply Requests', () => {
  for (const title of ['Supply request pending', 'Equipment request approved', 'Collection confirmed']) {
    expect(notificationDestination(notice(title), ['officer'])).toBe('/supplies');
  }
});
it('opens ticket notifications in the requester or technician work area', () => {
  expect(notificationDestination(notice('ICT ticket ICT-2026-001'), ['officer'])).toBe('/my-ict-tickets');
  expect(notificationDestination(notice('ICT ticket ICT-2026-001'), ['ict_admin'])).toBe('/ict');
});
it('uses reference text in legacy notifications and keeps procurement distinct from supplies', () => {
  expect(notificationDestination(notice('Request update', 'LNPATS/DAR/2026/000006'), ['officer'])).toBe('/command');
  expect(notificationDestination(notice('Procurement request approved'), ['system_admin'])).toBe('/procurement');
});
it('never turns notification text into external links or bypasses role access', () => {
  expect(notificationDestination(notice('https://example.com'), ['system_admin'])).toBeNull();
  expect(notificationDestination(notice('Your role has been updated'), ['officer'])).toBeNull();
  expect(notificationDestination(notice('Stock alert'), ['officer'])).toBeNull();
});