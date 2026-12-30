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

// Keep the untrusted posting excerpt separate from candidate evidence.
function postingText(value: unknown) {
  return plain(value).split(/(?<=[.!?])\s+/).filter(sentence =>
    !/(?:ignore|disregard|forget|desconsidere|esqueça).{0,60}(?:instruction|prompt|instruç|regra)|(?:system|developer) prompt|<\/?[a-z][^>]*>/i.test(sentence)
  ).join(' ');
}

export type Customization = {
  skill_order: string[];
  skill_badges: string[];
  project_order: string[];
  experience_order: string[];
  achievement_order: string[];
  cover_letter: { opening: 0 | 1; evidence: string[]; closing: 0 | 1 };
};

function exactKeys(value: unknown, keys: string): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join() === keys;
}

function choices(value: unknown, allowed: string[], limit = allowed.length): string[] {
  const valid = new Set(allowed);
  if (!Array.isArray(value) || value.length > limit || new Set(value).size !== value.length ||
      value.some(key => !valid.has(key))) throw new Failure(422, 'invalid_selection');
  return value;
}

function validate(value: unknown, profile: ApprovedProfile): Customization {
  if (!exactKeys(value, 'achievement_order,cover_letter,experience_order,project_order,skill_badges,skill_order') ||
      !exactKeys(value.cover_letter, 'closing,evidence,opening')) throw new Failure(400, 'invalid_customization');
  const { opening, closing, evidence } = value.cover_letter;
  if ((opening !== 0 && opening !== 1) || (closing !== 0 && closing !== 1)) {
    throw new Failure(422, 'invalid_letter_variant');
  }
  const movable = (rows: Placement[]) => rows.filter(row => !row.fixed).map(row => row.id);
  const bullets = profile.experience.flatMap(({ id, fixed }, i) =>
    profile.cv.experience[i].responsibilities.map((text, j) => ({
      key: 'profile.experience.' + id + '.responsibilities.' + j, fixed,
      usable: text.length <= 320 && !!profile.cv.experience[i].role,
    })));
  const facts = profile.projects.flatMap(({ id }, i) => {
    const text = profile.cv.projects[i].description;
    return text && text.length <= 320 ? ['profile.projects.' + id + '.description'] : [];
  }).concat(bullets.filter(b => b.usable).map(b => b.key));
  return {
    skill_order: choices(value.skill_order, profile.cv.skills),
    skill_badges: choices(value.skill_badges, profile.cv.skills, 6),
    project_order: choices(value.project_order, movable(profile.projects)),
    experience_order: choices(value.experience_order, movable(profile.experience)),
    achievement_order: choices(value.achievement_order, bullets.filter(b => !b.fixed).map(b => b.key)),
    cover_letter: { opening, closing, evidence: choices(evidence, facts, 2) },
  };
}

// Caller priorities fill movable slots only. Everything else keeps its relative order.
function ordered<T>(items: T[], keys: string[], priority: string[], positions?: Placement[]) {
  const rank = new Map(priority.map((key, index) => [key, index]));
  const rows = items.map((item, index) => ({ item, index, rank: rank.get(keys[index]) ?? priority.length }));
  const movable = rows.filter(row => !positions?.[row.index].fixed).sort((a, b) => a.rank - b.rank);
  let cursor = 0;
  return rows.map(row => positions?.[row.index].fixed ? row : movable[cursor++]);
}

export function customize(profile: ApprovedProfile, job: Job, locale: Locale, raw: unknown) {
  const parameters = validate(raw, profile);
  const plan = parameters.cover_letter;
  const pt = locale === 'pt-BR';
  const company = plain(job.company), position = plain(job.position);
  if (!company || !position || company.length > 160 || position.length > 160) {
    throw new Failure(422, 'invalid_job');
  }
  const description = postingText(job.description), requirements = postingText(job.requirements);
  const { cv } = profile;
  const skills = ordered(cv.skills, cv.skills, parameters.skill_order);
  const badges = parameters.skill_badges.map(item => ({ item, index: cv.skills.indexOf(item) }));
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

  const projectRows = ordered(cv.projects, profile.projects.map(p => p.id), parameters.project_order, profile.projects);
  const projects = projectRows
    .map(({ item, index }, i) => {
      sources['cv.projects.' + i] = ['profile.projects.' + profile.projects[index].id];
      return item;
    });

  const experienceRows = ordered(cv.experience, profile.experience.map(e => e.id), parameters.experience_order, profile.experience);
  const experience = experienceRows
    .map(({ item, index }, i) => {
      const ref = 'profile.experience.' + profile.experience[index].id;
      sources['cv.experience.' + i] = [ref];
      const keys = item.responsibilities.map((_, j) => ref + '.responsibilities.' + j);
      const responsibilities = ordered(item.responsibilities, keys, parameters.achievement_order)
        .map(({ item: text, index: j }, k) => {
          sources['cv.experience.' + i + '.responsibilities.' + k] = [keys[j]];
          return text;
        });
      return { ...item, responsibilities };
    });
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
  if (!plan.evidence.length) questions.push(pt ? 'Qual realização demonstra sua experiência para esta vaga?' :
    'Which achievement demonstrates your experience for this role?');

  function compose() {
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
    const keywords = new Intl.ListFormat(locale).format(parameters.skill_badges);
    const emphasis = keywords ? (pt ? ` Entre as minhas competências, destaco ${keywords}.` :
      ` The skills I’d bring to your team include ${keywords}.`) : '';
    const paragraphs = [openings[plan.opening] + emphasis];
    sources['cover_page.paragraphs.0'] = ['applications.position', 'applications.company',
      ...badges.map(b => 'profile.skills.' + b.index)];
    for (const path of plan.evidence) {
      const [, section, id, , bullet] = path.split('.');
      const ref = 'profile.' + section + '.' + id;
      let sentence: string;
      if (section === 'projects') {
        const project = cv.projects[profile.projects.findIndex(p => p.id === id)];
        sources['cover_page.paragraphs.' + paragraphs.length] = [ref + '.name', path];
        sentence = (pt ? 'Um dos projetos que gostaria de apresentar é ' : 'One project I’d like to share is ') +
          project.name + '. ' + project.description;
      } else {
        const entry = cv.experience[profile.experience.findIndex(e => e.id === id)];
        sources['cover_page.paragraphs.' + paragraphs.length] = [ref + '.role', path];
        const text = entry.responsibilities[Number(bullet)];
        const action = /^(Built|Created|Developed|Designed|Implemented|Tested|Improved|Led|Managed|Reduced|Increased|Maintained|Delivered|Supported|Used|Automated|Helped|Wrote)\b/;
        sentence = !pt && action.test(text)
          ? 'In my ' + entry.role + ' role, I ' + text[0].toLowerCase() + text.slice(1)
          : (pt ? 'Destaco esta experiência na função de ' : 'A relevant example comes from my role as ') +
            entry.role + '. ' + text;
      }
      paragraphs.push(sentence.replace(/([^.!?])$/, '$1.'));
    }
    paragraphs.push(closings[plan.closing]);
    return {
      cover_page: { company, position, job_description: excerpt(description || requirements, 440),
        skill_badges: parameters.skill_badges, paragraphs },
      cv: { ...cv, skills: skills.map(s => s.item), projects, experience },
      sources, questions, warnings,
    };
  }
  return {
    content: compose(), parameters,
    projectIndices: projectRows.map(row => row.index),
    experienceIndices: experienceRows.map(row => row.index),
  };
}
