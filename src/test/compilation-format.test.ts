import { describe, it, expect } from 'vitest';
import { sourceSections, serializeSections, restoreSections, compilationDate, type CompilationSections } from '../lib/compilation-format';

describe('compiled narrative data', () => {
  it('preserves source facts without inventing categories or conclusions', () => {
    const sections = sourceSections([{ employee_name: 'Officer A', employee_number: '42', duty_assignment: 'Installation', activities: 'Installed three projectors.', challenges: 'No nearby socket.', recommendations: 'Provide extension cords.' }]);
    expect(sections[1]).toContain('Installed three projectors.');
    expect(sections[2]).toContain('Officer A: No nearby socket.');
    expect(sections[3]).toBe('Officer A: Provide extension cords.');
    expect(sections[4]).toBe('');
  });
  it('keeps all edited narrative sections through saving and reopening', () => {
    const sections: CompilationSections = ['Summary', 'A. Operational Activities\nInstalled three projectors.\nB. Administrative Activities\nPrinted certificates.', 'Logistics Challenges\nNo nearby socket.\nICT Issues\nNone reported.\nWelfare Issues\nNone reported.', 'Provide extension cords.', 'Assignments completed.'];
    expect(restoreSections(serializeSections(sections), [])).toEqual(sections);
  });
  it('retains legacy summaries and source activities', () => {
    const restored = restoreSections('Existing executive summary', [{ activities: 'Original source activity' }]);
    expect(restored[0]).toBe('Existing executive summary');
    expect(restored[1]).toContain('Original source activity');
  });
  it('displays the report date like the supplied document in Liberia time', () => {
    expect(compilationDate('2026-11-03', '2026-11-03')).toBe('3 November 2026');
    expect(compilationDate('2026-11-03', '2026-11-04')).toBe('3 November 2026 — 4 November 2026');
  });
});
