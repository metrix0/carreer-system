import { draftFrom, draftPeriod, type Draft } from '../../app/cv/draft';
import { cvProfiles } from '../../app/cv/knowledge';
import type { customize } from './content';
import { Failure, type ApprovedProfile, type Locale } from './profile';

type Selection = ReturnType<typeof customize>;
export type PrintInput = {
  draft: Draft;
  cover: Selection['content']['cover_page'];
  locale: Locale;
};
export type DocumentInput = PrintInput | { draft: Draft; locale: Locale; cover?: never };

// Join the builder's own input fields to the validated ordering. Never look up
// projects by display name: duplicate names can have different links and bullets.
export function printInput(editor: unknown, profile: ApprovedProfile, selection: Selection, locale: Locale): PrintInput {
  if (locale !== 'en') throw new Failure(422, 'builder_locale_unavailable');
  if (!editor || typeof editor !== 'object' || !('updated_at' in editor) ||
      editor.updated_at !== profile.cv.updatedAt) throw new Failure(409, 'inputs_changed');
  const draft = 'source' in editor ? cvProfiles(editor).profile.en : draftFrom(editor);
  const sameRows=(a:string[],b:string[])=>a.length===b.length&&a.every((value,i)=>value===b[i]);
  const { cv, cover_page } = selection.content;
  const base = profile.cv;
  if (!draft.name || draft.name !== base.name || draft.projects.length !== base.projects.length ||
      draft.experience.length !== base.experience.length ||
      draft.projects.some((p, i) => p.name !== base.projects[i].name ||
        p.description !== base.projects[i].description || !sameRows(p.stack,base.projects[i].stack)) ||
      draft.experience.some((e, i) => e.role !== base.experience[i].role ||
        draftPeriod(e.dates,'en') !== base.experience[i].period || e.employer !== base.experience[i].employer ||
        !sameRows(e.responsibilities,base.experience[i].responsibilities))) {
    throw new Failure(409, 'builder_profile_mismatch');
  }
  const priority = new Map(selection.parameters.skill_order.map((label, i) => [label, i]));
  const rank = (label: string) => priority.get(label) ?? priority.size;
  const groups = draft.groups.map(group => ({
    ...group, items: [...group.items].sort((a, b) => rank(a) - rank(b)),
  })).sort((a, b) => rank(a.items[0]) - rank(b.items[0]));
  const available = new Set(groups.flatMap(g => g.items));
  if (cv.skills.some(skill => !available.has(skill))) throw new Failure(409, 'builder_profile_mismatch');

  return {
    locale, cover: cover_page,
    draft: {
      ...draft, groups,
      // Printing is offline. Never fetch the inferred portfolio photo URL.
      photo: '',
      projects: selection.projectIndices.map(i => draft.projects[i]),
      experience: selection.experienceIndices.map((i, position) => ({
        ...draft.experience[i], responsibilities: cv.experience[position].responsibilities,
      })),
    },
  };
}
