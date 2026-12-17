import type { AppRole } from './auth';
import { canOpenModule } from './role-management';
import { canOpenOfficerPath } from './officer-access';

/** Legacy notifications contain text/event keys, not record URLs. Only use known ERP routes. */
export function notificationDestination(n: { title: string; body: string | null; event_key: string | null }, roles: readonly AppRole[]) {
  const text = `${n.title} ${n.body ?? ''} ${n.event_key ?? ''}`.toLowerCase();
  let to: '/command' | '/supplies' | '/my-ict-tickets' | '/ict' | '/leave' | '/finance' | '/procurement' | '/hr' | '/role-management' | '/registry' | '/documents' | '/inventory' | '/facilities' | '/night-od' | null = null;
  if (/night od/.test(text)) to = '/night-od';
  else if (/ict.ticket|ict-tkt-|ict-\d{4}-/.test(text)) to = roles.some(r => ['ict_admin', 'ict_officer', 'system_admin'].includes(r)) ? '/ict' : '/my-ict-tickets';
  else if (/daily report|compiled report|compiled daily|lnpats\/dar|lnpats-dr-/.test(text)) to = '/command';
  else if (/role change|role has been|role updated/.test(text)) to = '/role-management';
  else if (/procurement|purchase order/.test(text)) to = '/procurement';
  else if (/cash request|expense|budget|finance/.test(text)) to = '/finance';
  else if (/leave/.test(text)) to = '/leave';
  else if (/supply|equipment request|collection|request sup/.test(text)) to = '/supplies';
  else if (/stock|inventory/.test(text)) to = '/inventory';
  else if (/attendance|biometric|personnel/.test(text)) to = '/hr';
  else if (/facility|work order/.test(text)) to = '/facilities';
  else if (/correspondence|registry/.test(text)) to = '/registry';
  else if (/document/.test(text)) to = '/documents';
  else if (/ict|service request/.test(text)) to = '/ict';
  return to && canOpenModule(roles, to) && canOpenOfficerPath(roles, to) ? to : null;
}