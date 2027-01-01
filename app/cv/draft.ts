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
  const presentedGroups = Array.isArray(raw.skill_groups) ? raw.skill_groups.map(record).map(group => ({
    label: text(group.label), items: [...new Set(strings(group.items))],
  })) : null;
  const portfolio = text(raw.portfolio);
  const site = webLink(portfolio);
  const fluent = /\b(?:Fluent in English|Inglês fluente)\.?$/i;
  const average = text(raw.average);
  const english = text(raw.english);
  const level = /^(?:[ABC][12]|basic|beginner|intermediate|upper intermediate|advanced|fluent|native|básico|iniciante|intermediário|avançado|fluente|nativo)$/i;
  const language = level.test(english) ? (pt ? 'Inglês' : 'English') + ' (' + english.toLowerCase() + ')' : '';
  return {
    locale, name: base.name, headline: text(localized.headline ?? raw.headline), phone: text(raw.phone), email: text(raw.email),
    portfolio, linkedin: text(raw.linkedin), github: text(raw.github),
    photo: site.startsWith('https://') ? new URL('/img/me.webp', site).href : '',
    flag: /^(BR|Brazil|Brasil)$/i.test(text(raw.country)),
    summary: base.summary,
    languages: language || (fluent.test(base.summary) ? (pt ? 'Inglês fluente' : 'Fluent English') : ''),
    grade: average ? (pt ? 'Média: ' + average.replace('.', ',') : 'Average: ' + average) + '/10' : '',
    groups: presentedGroups ?? categories.map(([key, label], i) => ({ label: pt ? portuguese[i] : label, items: [...new Set(strings(groups[key]))] })),
    education: base.education as (typeof base.education[number]&{ref?:string})[],
    experience: base.experience.map(({role, employer, period, responsibilities}) => ({
      role, employer, period, details: responsibilities.join('\n'),
    })) as {role:string;employer:string;period:string;details:string;ref?:string;stack?:string;integrations?:string}[],
    projects: (Array.isArray(projects) ? projects : []).map(record).map(p => ({
      name: text(p.name), description: text(p.description), url: text(p.url),
      details: strings(p.responsibilities).join('\n'), stack: strings(p.stack).join(', '),
    })).filter(project => project.name) as {name:string;description:string;url:string;details:string;stack:string;ref?:string;metric?:string}[],
    footer: pt ? 'Mais projetos em' : 'More projects at',
  };
}

export type Draft = ReturnType<typeof draftFrom>;
