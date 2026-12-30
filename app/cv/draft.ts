import { parseProfile } from './profile';

const categories = [
  ['frontend', 'Front-End'], ['backend', 'Back-end'], ['databases', 'Database'],
  ['programming', 'Programming'], ['tools', 'DevOps e Tools'], ['ai', 'Artificial Intelligence AI & LLMs'],
];

const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const strings = (v: unknown) => Array.isArray(v) ? v.map(text).filter(Boolean) : [];
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};

export function webLink(input: string) {
  const value = input.trim();
  if (!value || /[\s\\]/.test(value) || (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value))) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    if (!url.username && !url.password && url.hostname.includes('.')) return url.href;
  } catch { /* Partial input stays plain text. */ }
  return '';
}

export function draftFrom(value: unknown) {
  const raw = record(value);
  const base = parseProfile(raw);
  const groups = record(raw.groups);
  const portfolio = text(raw.portfolio);
  const site = webLink(portfolio);
  const emphasis = base.summary.match(/\bFluent in English\.?$/i)?.[0] ?? '';
  return {
    name: base.name, headline: text(raw.headline), phone: text(raw.phone), email: text(raw.email),
    portfolio, linkedin: text(raw.linkedin), github: text(raw.github),
    photo: site.startsWith('https://') ? new URL('/img/me.webp', site).href : '',
    flag: /^(BR|Brazil|Brasil)$/i.test(text(raw.country)),
    summary: base.summary.slice(0, base.summary.length - emphasis.length).trimEnd(),
    emphasis, languages: emphasis ? 'Fluent English' : '',
    grade: text(raw.average) ? 'Average: ' + text(raw.average) + '/10' : '',
    groups: categories.map(([key, label]) => ({ label, items: [...new Set(strings(groups[key]))] })),
    education: base.education,
    experience: base.experience.map(({role, employer, period, responsibilities}) => ({
      role, employer, period, details: responsibilities.join('\n'),
    })),
    projects: (Array.isArray(raw.projects) ? raw.projects : []).map(record).map(p => ({
      name: text(p.name), description: text(p.description), url: text(p.url),
      details: strings(p.responsibilities).join('\n'), stack: strings(p.stack).join(', '),
    })).filter(project => project.name),
    footer: 'More projects in',
  };
}

export type Draft = ReturnType<typeof draftFrom>;
