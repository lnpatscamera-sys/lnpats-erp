import { describe, expect, it } from 'vitest';
import { canOpenModule, primaryRole, roleChangeRoute } from '@/lib/role-management';

describe('role change rules', () => {
  it('lets HR change ordinary roles at once', () => {
    expect(roleChangeRoute(['officer', 'hr_officer'], ['officer', 'ict_officer'], 'storekeeper')).toBe('apply');
  });
  it('sends sensitive roles for approval', () => {
    for (const r of ['hr_admin', 'finance_officer'] as const) expect(roleChangeRoute(['hr_admin'], ['officer'], r)).toBe('approval');
  });
  it('reserves System Administrator and Commandant changes for the System Administrator', () => {
    expect(roleChangeRoute(['hr_officer'], ['officer'], 'system_admin')).toBe('denied');
    expect(roleChangeRoute(['hr_admin'], ['officer', 'commandant'], 'officer')).toBe('denied');
    expect(roleChangeRoute(['system_admin'], ['officer', 'commandant'], 'system_admin')).toBe('apply');
  });
  it('refuses anyone outside HR', () => {
    expect(roleChangeRoute(['commandant'], ['officer'], 'storekeeper')).toBe('denied');
  });
});

describe('menus follow the role', () => {
  it('hides modules outside the assigned role', () => {
    expect(canOpenModule(['officer', 'storekeeper'], '/inventory')).toBe(true);
    expect(canOpenModule(['officer', 'storekeeper'], '/hr')).toBe(false);
    expect(canOpenModule(['officer', 'hr_officer'], '/hr')).toBe(true);
    expect(canOpenModule(['officer', 'hr_officer'], '/inventory')).toBe(false);
    expect(canOpenModule(['officer', 'hr_officer'], '/admin/users')).toBe(false);
    expect(canOpenModule(['system_admin'], '/admin/users')).toBe(true);
  });
  it('keeps shared and unlisted pages open', () => {
    expect(canOpenModule(['officer', 'media_officer'], '/command')).toBe(true);
    expect(canOpenModule(['officer'], '/equipment-request')).toBe(true);
  });
  it('titles the dashboard by the most senior role', () => {
    expect(primaryRole(['officer', 'ict_officer', 'ict_admin'])).toBe('ict_admin');
    expect(primaryRole(['officer'])).toBe('officer');
  });
});
