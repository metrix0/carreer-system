import { Failure, type ApprovedProfile } from './profile';

// The API validator and the manual form consume the same editable fields.
// IDs, revisions and authentication are supplied by the caller, never typed.
export const jobFields = [
  { key: 'company', label: 'Company', limit: 160, required: true },
  { key: 'position', label: 'Position', limit: 160, required: true },
  { key: 'description', label: 'Job description excerpt', limit: 440, required: false },
] as const;

type Option = { value: string; label: string };
export type Field = {
  key: string; label: string; section: 'letter' | 'order';
} & (
  | { kind: 'list'; options: Option[]; limit?: number }
  | { kind: 'variant'; options: readonly string[] }
);

export function customizationFields(profile: ApprovedProfile) {
  const { cv } = profile;
  const skills = cv.skills.map(value => ({ value, label: value }));
  const bullets = profile.experience.flatMap(({ id, fixed }, i) =>
    cv.experience[i].responsibilities.map((text, j) => ({
      value: 'profile.experience.' + id + '.responsibilities.' + j,
      label: [cv.experience[i].role, text].filter(Boolean).join(' · '),
      fixed, usable: text.length <= 320 && !!cv.experience[i].role,
    })));
  const evidence = profile.projects.flatMap(({ id }, i) => {
    const project = cv.projects[i];
    return project.description && project.description.length <= 320
      ? [{ value: 'profile.projects.' + id + '.description', label: project.name + ' · ' + project.description }] : [];
  }).concat(bullets.filter(b => b.usable));
  return [
    { key: 'skill_badges', section: 'letter', label: 'Skill badges', kind: 'list', options: skills, limit: 6 },
    { key: 'cover_letter.opening', section: 'letter', label: 'Opening', kind: 'variant', options: ['Direct application', 'Express interest'] },
    { key: 'cover_letter.closing', section: 'letter', label: 'Closing', kind: 'variant', options: ['Thank the reader', 'Invite a discussion'] },
    { key: 'cover_letter.evidence', section: 'letter', label: 'Supporting examples', kind: 'list', options: evidence, limit: 2 },
    { key: 'skill_order', section: 'order', label: 'Skills', kind: 'list', options: skills },
    { key: 'project_order', section: 'order', label: 'Projects', kind: 'list',
      options: profile.projects.flatMap(({ id, fixed }, i) => fixed ? [] : [{ value: id, label: cv.projects[i].name }]) },
    { key: 'experience_order', section: 'order', label: 'Experience', kind: 'list',
      options: profile.experience.flatMap(({ id, fixed }, i) => fixed ? [] : [{
        value: id, label: [cv.experience[i].role, cv.experience[i].employer].filter(Boolean).join(' · '),
      }]) },
    { key: 'achievement_order', section: 'order', label: 'Achievements', kind: 'list', options: bullets.filter(b => !b.fixed) },
  ] as const satisfies readonly Field[];
}

type Definition = ReturnType<typeof customizationFields>[number];
type Index<K> = K extends `${infer N extends number}` ? N : never;
type Value<F extends Definition> = F extends {kind: 'variant'} ? Index<keyof F['options']> : string[];
export type Customization = {
  [F in Definition as F['key'] extends `cover_letter.${string}` ? never : F['key']]: Value<F>
} & { cover_letter: {
  [F in Definition as F['key'] extends `cover_letter.${infer K}` ? K : never]: Value<F>
} };

export type FormValues = Record<string, string[] | number>;

export function toParameters(fields: readonly Field[], values: FormValues) {
  const letter: Record<string, unknown> = {};
  const result: Record<string, unknown> = { cover_letter: letter };
  for (const field of fields) {
    const value = values[field.key] ?? (field.kind === 'list' ? [] : 0);
    if (field.key.startsWith('cover_letter.')) letter[field.key.split('.')[1]] = value;
    else result[field.key] = value;
  }
  return result as Customization;
}

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Failure(400, 'invalid_customization');
  return input as Record<string, unknown>;
}

export function validate(value: unknown, profile: ApprovedProfile): Customization {
  const fields = customizationFields(profile);
  const root = record(value), letter = record(root.cover_letter);
  const expected = fields.filter(f => f.key.startsWith('cover_letter.')).length;
  if (Object.keys(root).length !== fields.length - expected + 1 || Object.keys(letter).length !== expected) {
    throw new Failure(400, 'invalid_customization');
  }
  const values: FormValues = {};
  for (const field of fields) {
    const [section, key] = field.key.split('.');
    const source = key ? letter : root;
    if (!Object.hasOwn(source, key || section)) throw new Failure(400, 'invalid_customization');
    const choice = source[key || section];
    if (field.kind === 'variant') {
      if (typeof choice !== 'number' || !Number.isInteger(choice) || field.options[choice] === undefined) {
        throw new Failure(422, 'invalid_letter_variant');
      }
    } else {
      const allowed = new Set(field.options.map(option => option.value));
      const max = 'limit' in field ? field.limit : allowed.size;
      if (!Array.isArray(choice) || choice.length > max || new Set(choice).size !== choice.length ||
          choice.some(key => !allowed.has(key))) throw new Failure(422, 'invalid_selection');
    }
    values[field.key] = choice;
  }
  return toParameters(fields, values);
}
