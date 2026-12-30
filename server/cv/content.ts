import { Failure, type ApprovedProfile, type Locale, type Placement } from './profile';

export type Job = {
  id: string; updated_at: string; company: string; position: string;
  requirements: string | null; description: unknown; importance: number | null;
};

function plain(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function excerpt(value: unknown, max: number) {
  const text = plain(value);
  if (text.length <= max) return text;
  return text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

// Display hygiene for the attributed employer excerpt. The security boundary is
// structural: no posting strings enter the model or become candidate evidence.
function postingText(value: unknown) {
  return plain(value).split(/(?<=[.!?])\s+/).filter(sentence =>
    !/(?:ignore|disregard|forget|desconsidere|esqueça).{0,60}(?:instruction|prompt|instruç|regra)|(?:system|developer) prompt|<\/?[a-z][^>]*>/i.test(sentence)
  ).join(' ');
}

function words(text: string) {
  return new Set(text.toLowerCase().match(/\.?[\p{L}\d]+(?:[.-][\p{L}\d]+)*(?:\+\+|#)?/gu) ?? []);
}

function matches(text: string, skill: string) {
  const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\p{L}\\d+#])' + escaped + '(?![\\p{L}\\d+#])', 'u').test(text.toLowerCase());
}

// Sort only the movable subsequence, then refill just those slots. Ties retain source order.
function ranked<T>(items: T[], score: (item: T) => number, positions?: Placement[]) {
  const rows = items.map((item, index) => ({ item, index, score: score(item) }));
  const free = rows.filter(row => !positions?.[row.index].fixed).sort((a, b) => b.score - a.score);
  let cursor = 0;
  return rows.map(row => positions?.[row.index].fixed ? row : free[cursor++]);
}

export type LetterInput = {
  locale: Locale;
  keywords: string[];
  evidence: { id: number; text: string }[];
};
export type Plan = { opening: number; evidence: number[]; closing: number };

export function validatePlan(value: unknown, input: LetterInput): Plan {
  const draft = value as Partial<Plan> | null;
  const choices = draft?.evidence;
  if (!draft || Object.keys(draft).sort().join() !== 'closing,evidence,opening' ||
      !(draft.opening === 0 || draft.opening === 1) || !(draft.closing === 0 || draft.closing === 1) ||
      !Array.isArray(choices) || choices.length !== Math.min(2, input.evidence.length) ||
      new Set(choices).size !== choices.length ||
      choices.some(i => !Number.isInteger(i) || !input.evidence[i])) {
    throw new Failure(502, 'unsupported_letter_content');
  }
  return { opening: draft.opening, evidence: choices, closing: draft.closing };
}

export function prepare(profile: ApprovedProfile, job: Job, locale: Locale) {
  const pt = locale === 'pt-BR';
  const company = plain(job.company), position = plain(job.position);
  if (!company || !position || company.length > 160 || position.length > 160) {
    throw new Failure(422, 'invalid_job');
  }
  const description = postingText(job.description), requirements = postingText(job.requirements);
  const posting = [position, requirements, description].join(' ').slice(0, 32000);
  const terms = words(posting);
  const { cv } = profile;
  const skills = ranked(cv.skills, skill =>
    (matches(position, skill) ? 4 : 0) + (matches(requirements, skill) ? 2 : 0) +
    (matches(description, skill) ? 1 : 0));
  const matched = skills.filter(s => s.score > 0);
  const badges = matched.slice(0, 6);
  function relevance(text: string) {
    const overlap = [...words(text)].filter(word => word.length > 3 && terms.has(word)).length;
    return Math.min(overlap, 8) + matched.reduce((n, s) => n + (matches(text, s.item) ? 10 * s.score : 0), 0);
  }

  const sources: Record<string, string[]> = {
    'cover_page.company': ['applications.company'],
    'cover_page.position': ['applications.position'],
    'cover_page.job_description': [description ? 'applications.source_data.description' : 'applications.requirements'],
  };
  for (const key of ['name', 'links', 'location', 'summary', 'education', 'languages']) {
    sources['cv.' + key] = ['profile.' + key];
  }
  skills.forEach((row, i) => { sources['cv.skills.' + i] = ['profile.skills.' + row.index]; });
  badges.forEach((row, i) => { sources['cover_page.skill_badges.' + i] = ['profile.skills.' + row.index]; });

  const facts: { refs: string[]; text: string; sentence: string; score: number }[] = [];
  const projects = ranked(cv.projects, p => relevance([p.name, p.description, ...p.stack].join(' ')), profile.projects)
    .map(({ item, index, score }, i) => {
      const ref = 'profile.projects.' + profile.projects[index].id;
      sources['cv.projects.' + i] = [ref];
      if (item.description && item.description.length <= 320 && score > 0) {
        facts.push({ refs: [ref + '.name', ref + '.description'], text: item.description,
          sentence: (pt ? 'Um dos projetos que gostaria de apresentar é ' : 'One project I’d like to share is ') +
            item.name + '. ' + item.description, score });
      }
      return item;
    });

  const experience = ranked(cv.experience, e => relevance([e.role, ...e.responsibilities].join(' ')), profile.experience)
    .map(({ item, index }, i) => {
      const { id, fixed } = profile.experience[index];
      const ref = 'profile.experience.' + id;
      sources['cv.experience.' + i] = [ref];
      const responsibilities = ranked(item.responsibilities, text => fixed ? 0 : relevance(text))
        .map(({ item: text, index: j }, k) => {
          const path = ref + '.responsibilities.' + j;
          sources['cv.experience.' + i + '.responsibilities.' + k] = [path];
          const score = relevance(text);
          if (score > 0 && text.length <= 320 && item.role) {
            const action = /^(Built|Created|Developed|Designed|Implemented|Tested|Improved|Led|Managed|Reduced|Increased|Maintained|Delivered|Supported|Used|Automated|Helped|Wrote)\b/;
            const sentence = !pt && action.test(text)
              ? 'In my ' + item.role + ' role, I ' + text[0].toLowerCase() + text.slice(1)
              : (pt ? 'Destaco esta experiência na função de ' : 'A relevant example comes from my role as ') +
                item.role + '. ' + text;
            facts.push({ refs: [ref + '.role', path], text, score, sentence });
          }
          return text;
        });
      return { ...item, responsibilities };
    });
  const examples = facts.sort((a, b) => b.score - a.score).slice(0, 8);
  const input: LetterInput = {
    locale, keywords: badges.map(b => b.item),
    evidence: examples.map(({ text }, id) => ({ id, text })),
  };
  const questions: string[] = [];
  const warnings: string[] = [];
  if (description !== plain(job.description) || requirements !== plain(job.requirements)) {
    warnings.push('posting_text_filtered');
  }
  if (profile.legacy) warnings.push('placement_unavailable_order_preserved');
  if (!description) warnings.push('job_description_missing');
  if ((description || requirements).length > 440) warnings.push('job_description_excerpt');
  if (!badges.length) questions.push(pt ? 'Quais competências da vaga você pode confirmar?' :
    'Which skills listed in the posting can you confirm?');
  if (!examples.length) questions.push(pt ? 'Qual realização demonstra sua experiência para esta vaga?' :
    'Which achievement demonstrates your experience for this role?');

  function compose(plan: Plan) {
    const openings = pt ? [
      `Gostaria de me candidatar à vaga de ${position} na ${company}.`,
      `Escrevo para apresentar minha candidatura à vaga de ${position} na ${company}.`,
    ] : [
      `I’m applying for the ${position} role at ${company}.`,
      `I’m writing to express my interest in the ${position} position at ${company}.`,
    ];
    const closings = pt ? [
      'Agradeço a atenção e fico à disposição para conversar sobre as prioridades da equipe.',
      'Gostaria de conversar sobre os próximos desafios da equipe e como posso contribuir.',
    ] : [
      'Thank you for considering my application. I’d welcome a conversation about your team’s priorities.',
      'I’d love to hear what the team plans to tackle next and discuss how I could contribute.',
    ];
    const keywords = new Intl.ListFormat(locale).format(input.keywords);
    const emphasis = keywords ? (pt ? ` Entre as minhas competências, destaco ${keywords}.` :
      ` The skills I’d bring to your team include ${keywords}.`) : '';
    const paragraphs = [openings[plan.opening] + emphasis];
    sources['cover_page.paragraphs.0'] = ['applications.position', 'applications.company',
      ...badges.map(b => 'profile.skills.' + b.index)];
    for (const index of plan.evidence) {
      sources['cover_page.paragraphs.' + paragraphs.length] = examples[index].refs;
      paragraphs.push(examples[index].sentence.replace(/([^.!?])$/, '$1.'));
    }
    paragraphs.push(closings[plan.closing]);
    return {
      cover_page: { company, position, job_description: excerpt(description || requirements, 440),
        skill_badges: input.keywords, paragraphs },
      cv: { ...cv, skills: skills.map(s => s.item), projects, experience },
      sources, questions, warnings,
    };
  }
  return { input, compose };
}
