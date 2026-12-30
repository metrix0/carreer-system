type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function records(value: unknown) {
  return Array.isArray(value) ? value.map(fields) : [];
}

// Do not copy arbitrary response keys into state, including on nested entries.
export function parseProfile(value: unknown) {
  const data = fields(value);
  if (data.version !== 1 || !Number.isFinite(Date.parse(text(data.updated_at)))) {
    throw new Error('Invalid CV profile');
  }
  return {
    updatedAt: text(data.updated_at),
    name: text(data.name),
    location: [data.city, data.country].map(text).filter(Boolean).join(', '),
    links: [data.portfolio, data.linkedin, data.github].map(text).filter(Boolean),
    summary: text(data.summary),
    experience: records(data.experience).map(job => ({
      role: text(job.role), employer: text(job.employer), period: text(job.period),
      responsibilities: list(job.responsibilities),
    })).filter(job => job.role || job.employer),
    projects: records(data.projects).map(project => ({
      name: text(project.name), description: text(project.description), stack: list(project.stack),
    })).filter(project => project.name),
    education: records(data.education).map(study => ({
      course: text(study.course), institution: text(study.institution), period: text(study.period),
    })).filter(study => study.course || study.institution),
    skills: [...new Set(list(data.skills))],
    languages: [
      text(data.english) && 'English · ' + text(data.english),
      text(data.spanish) && 'Spanish · ' + text(data.spanish),
    ].filter(Boolean),
  };
}

export type Profile = ReturnType<typeof parseProfile>;

export function applicationContext(values: string[]) {
  if (!values.length) return { id: null, invalid: false };
  const valid = values.length === 1 &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(values[0]);
  return { id: valid ? values[0].toLowerCase() : null, invalid: !valid };
}
