import { LIBERIA_TIME_ZONE } from './time';

export const COMPILATION_HEADINGS = ['1. Executive Summary', '2. Activities Conducted', '3. Issues and Challenges', '4. Recommendations', '5. Conclusion'] as const;
export type CompilationSource = { officer_id?: string; employee_name?: string; employee_number?: string | null; duty_assignment?: string; activities?: string; tasks_completed?: string | null; challenges?: string | null; recommendations?: string | null };
export type CompilationSections = [string, string, string, string, string];

export function sourceSections(sources: CompilationSource[]): CompilationSections {
  const activities = sources.map(r => `${r.duty_assignment || 'Activity'}\nOfficer: ${r.employee_name || 'Not recorded'} (${r.employee_number || 'ID not recorded'})\nActivity: ${r.activities || 'None reported.'}${r.tasks_completed ? `\nCompleted tasks: ${r.tasks_completed}` : ''}`).join('\n\n');
  const challenges = sources.filter(r => r.challenges?.trim()).map(r => `${r.employee_name}: ${r.challenges}`).join('\n');
  const recommendations = sources.filter(r => r.recommendations?.trim()).map(r => `${r.employee_name}: ${r.recommendations}`).join('\n');
  return ['', `A. Operational Activities\n\nB. Administrative Activities\n\nSelected activities — place each under the appropriate heading:\n${activities}`, `Logistics Challenges\n\nICT Issues\n\nWelfare Issues${challenges ? `\n\nReported challenges — place each under the appropriate heading:\n${challenges}` : '\n\nNone reported in the selected source reports.'}`, recommendations || 'None reported.', ''];
}

export function serializeSections(sections: CompilationSections) {
  return COMPILATION_HEADINGS.map((h, i) => `${h}\n${sections[i] || 'Not provided.'}`).join('\n\n');
}

export function restoreSections(text: string | null, sources: CompilationSource[]): CompilationSections {
  const fallback = sourceSections(sources);
  if (!text) return fallback;
  if (!COMPILATION_HEADINGS.every(h => text.includes(h))) { fallback[0] = text; return fallback; }
  return COMPILATION_HEADINGS.map((heading, i) => {
    const start = text.indexOf(heading) + heading.length;
    const next = COMPILATION_HEADINGS[i + 1];
    return text.slice(start, next ? text.indexOf(next, start) : undefined).trim();
  }) as CompilationSections;
}

export function compilationDate(start: string, end: string) {
  const format = (d: string) => new Intl.DateTimeFormat('en-GB', { timeZone: LIBERIA_TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${d}T12:00:00Z`));
  return start === end ? format(start) : `${format(start)} — ${format(end)}`;
}