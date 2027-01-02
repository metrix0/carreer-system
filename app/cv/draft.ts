import { parseProfile } from './profile';
import { historyPeriod, validHistoryDate } from '../../lib/publication.mjs';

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

// Legacy API text is kept as a single row; never infer row boundaries from punctuation.
const textRows = (value: unknown): string[] => Array.isArray(value) ? strings(value) : text(value) ? [text(value)] : [];
export type DraftDates = {start_date:string; end_date:string; labelOverride?:string; period?:never} | {period:string; start_date?:never; end_date?:never};
export function draftPeriod(dates: DraftDates, locale: Locale) {
  if (dates.period !== undefined) return dates.period;
  return dates.labelOverride ?? (validHistoryDate(dates.start_date) ? historyPeriod({}, locale, dates).value : '');
}
export type DraftJob = {role:string;employer:string;dates:DraftDates;responsibilities:string[];ref?:string;stack?:string[];integrations?:string[]};
export type DraftSchool = {course:string;institution:string;dates:DraftDates;status?:string;ref?:string};
export type DraftProject = {name:string;description:string;url:string;responsibilities:string[];stack:string[];ref?:string;metric?:string};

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
    locale, name: base.name, headline: textRows(localized.headline ?? raw.headline), phone: text(raw.phone), email: text(raw.email),
    portfolio, linkedin: text(raw.linkedin), github: text(raw.github),
    photo: site.startsWith('https://') ? new URL('/img/me.webp', site).href : '',
    flag: /^(BR|Brazil|Brasil)$/i.test(text(raw.country)),
    summary: textRows(localized.summary ?? raw.summary),
    languages: language || (fluent.test(base.summary) ? (pt ? 'Inglês fluente' : 'Fluent English') : ''),
    grade: average ? (pt ? 'Média: ' + average.replace('.', ',') : 'Average: ' + average) + '/10' : '',
    groups: presentedGroups ?? categories.map(([key, label], i) => ({ label: pt ? portuguese[i] : label, items: [...new Set(strings(groups[key]))] })),
    education: base.education.map(({course,institution,period})=>({course,institution,dates:{period}})) as DraftSchool[],
    experience: base.experience.map(({role, employer, period, responsibilities}) => ({
      role, employer, dates:{period}, responsibilities,
    })) as DraftJob[],
    projects: (Array.isArray(projects) ? projects : []).map(record).map(p => ({
      name: text(p.name), description: text(p.description), url: text(p.url),
      responsibilities: strings(p.responsibilities), stack: strings(p.stack),
    })).filter(project => project.name) as DraftProject[],
    footer: pt ? 'Mais projetos em' : 'More projects at',
  };
}

export type Draft = ReturnType<typeof draftFrom>;

export function currentEducationHeading({education, locale}: Pick<Draft, 'education' | 'locale'>) {
  const study = education.find(({course, institution, status}) =>
    !!course.trim() && !!institution.trim() && /^(?:cursando|em andamento|in progress|enrolled|ongoing)$/i.test(status ?? ''));
  if (!study) return;

  const subject = study.course.trim().replace(/^(?:bacharelado em|bachelor(?:['’]s)?(?: degree)? in)\s+/i, '');
  const institution = study.institution.trim();
  const school = institution.match(/\(([A-Z][A-Z0-9]{1,})\)$/)?.[1] ?? institution;
  const text = locale === 'pt' ? `${subject} · ${school}` : `${subject} student at ${school}`;
  return {text, ref: study.ref};
}
