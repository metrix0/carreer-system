import { parseProfile, type Profile } from '../../app/cv/profile';

export type Locale = 'en' | 'pt-BR';
export type Placement = { id: string; fixed: boolean };
export type ApprovedProfile = {
  cv: Profile;
  experience: Placement[];
  projects: Placement[];
  legacy: boolean;
};

export class Failure extends Error {
  constructor(public status: number, code: string) { super(code); }
}

// V1 cannot tell which entries are movable. Preserve every slot until the
// coordinated projection supplies explicit placement metadata for every item.
export function approvedProfile(raw: unknown, locale: Locale): ApprovedProfile {
  if (!raw || typeof raw !== 'object') throw new Failure(422, 'invalid_profile');
  const data = raw as Record<string, unknown>;
  const legacy = data.version === 1;
  if (legacy ? locale !== 'en' : data.version !== 2 || data.locale !== locale) {
    throw new Failure(422, 'approved_locale_required');
  }
  // V2 retains the v1 field allowlist. Metadata is kept separate from renderable content.
  const cv = parseProfile({ ...data, version: 1 });
  function placements(section: 'experience' | 'projects') {
    if (legacy) return cv[section].map((_, i) => ({ id: String(i), fixed: true }));
    const rows = data[section];
    if (!Array.isArray(rows) || rows.length !== cv[section].length) {
      throw new Failure(422, 'invalid_placement');
    }
    const seen = new Set<string>();
    return rows.map(row => {
      if (typeof row?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(row.id) ||
          seen.has(row.id) || typeof row.fixed !== 'boolean') {
        throw new Failure(422, 'invalid_placement');
      }
      seen.add(row.id);
      return { id: row.id, fixed: row.fixed };
    });
  }

  // A language note or conditional instruction is not a CV proficiency level.
  const level = /^(?:[ABC][12]|basic|beginner|intermediate|upper intermediate|advanced|fluent|native|básico|iniciante|intermediário|avançado|fluente|nativo)$/i;
  cv.languages = cv.languages.filter(line => level.test(line.slice(line.indexOf('· ') + 2)))
    .map(line => locale === 'en' ? line : line.replace(/^English ·/, 'Inglês ·').replace(/^Spanish ·/, 'Espanhol ·'));
  return { cv, legacy, projects: placements('projects'), experience: placements('experience') };
}
