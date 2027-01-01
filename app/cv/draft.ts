import { parseProfile } from './profile';

const categories = [
  ['frontend', 'Frontend'], ['backend', 'Backend'], ['databases', 'Databases'],
  ['programming', 'Programming'], ['tools', 'DevOps & tools'], ['ai', 'AI & LLMs'],
];
export type Locale = 'en' | 'pt';
const portuguese = ['Frontend', 'Backend', 'Bancos de dados', 'Programação', 'DevOps e ferramentas', 'IA e LLMs'];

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

export function draftFrom(value: unknown, locale: Locale = 'en') {
  const raw = record(value);
  const pt = locale === 'pt';
  const localized = record(raw[locale]);
  const projects = localized.projects ?? raw.projects;
  const base = parseProfile({
    ...raw,
    summary: localized.summary ?? raw.summary,
    experience: localized.experience ?? raw.experience,
    education: localized.education ?? raw.education,
  });
  const groups = record(raw.groups);
  const portfolio = text(raw.portfolio);
  const site = webLink(portfolio);
  const fluent = /\b(?:Fluent in English|Inglês fluente)\.?$/i;
  const average = text(raw.average);
  return {
    locale, name: base.name, headline: text(localized.headline ?? raw.headline), phone: text(raw.phone), email: text(raw.email),
    portfolio, linkedin: text(raw.linkedin), github: text(raw.github),
    photo: site.startsWith('https://') ? new URL('/img/me.webp', site).href : '',
    flag: /^(BR|Brazil|Brasil)$/i.test(text(raw.country)),
    summary: base.summary,
    languages: /^(?:fluente|fluent)\b/i.test(text(raw.english)) || fluent.test(base.summary) ? (pt ? 'Inglês fluente' : 'Fluent English') : '',
    grade: average ? (pt ? 'Média: ' + average.replace('.', ',') : 'Average: ' + average) + '/10' : '',
    groups: categories.map(([key, label], i) => ({ label: pt ? portuguese[i] : label, items: [...new Set(strings(groups[key]))] })),
    education: base.education,
    experience: base.experience.map(({role, employer, period, responsibilities}) => ({
      role, employer, period, details: responsibilities.join('\n'),
    })),
    projects: (Array.isArray(projects) ? projects : []).map(record).map(p => ({
      name: text(p.name), description: text(p.description), url: text(p.url),
      details: strings(p.responsibilities).join('\n'), stack: strings(p.stack).join(', '),
    })).filter(project => project.name),
    footer: pt ? 'Mais projetos em' : 'More projects at',
  };
}

type BaseDraft = ReturnType<typeof draftFrom>;
type Keyed<T> = T & {knowledgeId?: number};
export type Draft = Omit<BaseDraft,'groups'|'education'|'experience'|'projects'> & {
  groups: (BaseDraft['groups'][number] & {knowledgeKey?:string})[];
  education: Keyed<BaseDraft['education'][number]>[];
  experience: Keyed<BaseDraft['experience'][number]>[];
  projects: (Keyed<BaseDraft['projects'][number]> & {metric?:string})[];
};
