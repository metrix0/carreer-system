import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationContext, parseProfile } from '../app/cv/profile';
import { draftFrom, webLink } from '../app/cv/draft';
import { renderCvSummary, renderSummary } from '../app/cv/markdown';
import { moveSkill, reorder } from '../app/cv/order';

test('reordering preserves the source and moves the whole entry', () => {
  const input = [{role:'A', details:'one'}, {role:'B', details:'two'}, {role:'C', details:'three'}];
  const moved = reorder(input, 0, 2);
  assert.deepEqual(moved.map(job => job.details), ['two','three','one']);
  assert.deepEqual(reorder(moved, 2, 0), input);
  assert.equal(reorder(input, 0, -1), input);
  assert.equal(reorder(input, 1, 3), input);
});

test('skills move inside a category, across categories and into an empty category', () => {
  const groups = [{label:'Web',items:['HTML','CSS']},{label:'Tools',items:['Git']},{label:'New',items:[]}];
  assert.deepEqual(moveSkill(groups, 0, 0, 0, 1)[0].items, ['CSS','HTML']);
  const moved = moveSkill(groups, 0, 1, 1, 0);
  assert.deepEqual(moved.map(g => g.items), [['HTML'],['CSS','Git'],[]]);
  assert.deepEqual(moveSkill(moved, 1, 1, 2, 0).map(g => g.items), [['HTML'],['CSS'],['Git']]);
  assert.deepEqual(groups[0].items, ['HTML','CSS']);
});

const base = { version: 1, updated_at: '2026-05-12T12:00:00Z' };

test('editor maps only CV fields, keeps skill groups and isolates draft edits', () => {
  const raw = {
    ...base, headline: 'Engineer', summary: 'I build tools. Fluent in English.',
    groups: { frontend: ['React', 'CSS', 'CSS'], backend: ['Go'], notes: ['PRIVATE'] },
    phone: '000', email: 'test@example.org', average: '8.1', english: 'PRIVATE',
    projects: [{name: 'Example', responsibilities: ['One', 'Two'], notes: 'PRIVATE'}],
    source_documents: { text: 'PRIVATE' }, declarations: 'PRIVATE',
  };
  const draft = draftFrom(raw);
  assert.deepEqual(draft.summary, [raw.summary]);
  assert.deepEqual(draftFrom(raw, 'pt').summary, [raw.summary]);
  assert.equal(draft.grade, 'Average: 8.1/10');
  assert.deepEqual(draft.groups[0].items, ['React', 'CSS']);
  assert.deepEqual(draft.projects[0].responsibilities, ['One','Two']);
  assert.equal(draft.email, raw.email);
  assert.doesNotMatch(JSON.stringify(draft), /PRIVATE/);
  draft.groups[0].items.push('Vue');
  assert.equal(raw.groups.frontend.includes('Vue'), false);
  assert.equal(draftFrom(base).languages, '');
});

test('language drafts keep matching content and independent editable fields', () => {
  const raw = {
    ...base, summary:'English', headline:'Engineer', groups:{frontend:['CSS']},
    experience:[{role:'Estágio'}], pt:{summary:'Resumo. Inglês fluente.', headline:'Engenharia'},
    en:{experience:[{role:'Intern', notes:'PRIVATE'}], projects:[{name:'Demo',salary:'PRIVATE'}]},
  };
  const en = draftFrom(raw), pt = draftFrom(raw, 'pt');
  assert.deepEqual(en.summary, ['English']);
  assert.deepEqual(pt.summary, ['Resumo. Inglês fluente.']);
  assert.deepEqual(pt.headline, ['Engenharia']);
  assert.equal(en.experience[0].role, 'Intern');
  assert.equal(pt.experience[0].role, 'Estágio');
  assert.doesNotMatch(JSON.stringify(en), /PRIVATE/);
  en.groups[0].items.push('Vue');
  assert.deepEqual(pt.groups[0].items, ['CSS']);
});

test('summary supports Markdown without active HTML, embeds or unsafe links', () => {
  const html = renderSummary('**Bold** *italic*\n[Website](https://example.org)\n\n- one\n- two');
  assert.match(html, /<strong>Bold<\/strong> <em>italic<\/em><br>/);
  assert.match(html, /<a href="https:\/\/example.org"/);
  assert.match(html, /<li>two<\/li>/);
  const attack = renderSummary('<svg onload="alert(1)"> ![photo](https://example.org/img) [bad](javascript:alert) [local](/admin)');
  assert.doesNotMatch(attack, /<svg|<img|href="(?:javascript:|\/admin)/);
});

test('the CV emphasizes the first two Knowledge entries and preserves multiline Markdown', () => {
  const summary = renderCvSummary(['Built a **dashboard**.\nContinuation.', 'Launched **five sites**.', 'Worked on APIs.\n\n- Wrote tests']);
  assert.equal(summary.lead.length,2);
  assert.match(summary.lead[0], /Built a <strong>dashboard<\/strong>\.<br>/);
  assert.match(summary.lead[0], /Continuation/);
  assert.match(summary.lead[1], /Launched <strong>five sites<\/strong>/);
  assert.equal(summary.body.length,1);
  assert.match(summary.body[0], /<p>Worked on APIs\.<\/p>/);
  assert.match(summary.body[0], /<li>Wrote tests<\/li>/);
  const literal = renderCvSummary(['**Opened\non the next line**', '<iframe>', '- Wrote tests']);
  assert.match(literal.lead[0], /<strong>Opened<br>\non the next line<\/strong>/);
  assert.match(literal.lead[1], /&lt;iframe&gt;/);
  assert.match(literal.body[0], /<li>Wrote tests<\/li>/);
  const isolated=renderCvSummary(['**Unclosed', 'Next**']);
  assert.doesNotMatch(isolated.lead.join(''), /<strong>/);
});

test('draft web links reject credentials and executable protocols', () => {
  assert.equal(webLink('example.org/path'), 'https://example.org/path');
  assert.equal(webLink('https://example.org/'), 'https://example.org/');
  for (const link of ['javascript:alert(1)', 'data:text/html,test', 'https://user@example.org']) {
    assert.equal(webLink(link), '');
  }
});

test('CV accepts a single optional application UUID as context only', () => {
  const id = '4e27b0b7-23be-40ae-899b-56265566afed';
  assert.deepEqual(applicationContext([]), { id: null, invalid: false });
  assert.deepEqual(applicationContext([id.toUpperCase()]), { id, invalid: false });
  for (const input of [[''], ['abc'], [id, id], [id + '/path']]) {
    assert.deepEqual(applicationContext(input), { id: null, invalid: true });
  }
});

test('CV rejects unrelated payloads and unsupported versions', () => {
  for (const value of [null, { knowledge: {}, identity: {} }, { ...base, version: 2 }, { ...base, updated_at: '' }]) {
    assert.throws(() => parseProfile(value));
  }
});

test('CV only keeps approved fields and scalar values at every level', () => {
  const profile = parseProfile({
    ...base, name: 'Test Person', city: 'Recife', country: 'Brazil',
    identity: 'PRIVATE', compensation: 'PRIVATE', declarations: 'PRIVATE', notes: 'PRIVATE',
    portfolio: { url: 'PRIVATE' }, github: 'https://example.org', phone: 'PRIVATE',
    experience: [{ role: 'Developer', salary: 'PRIVATE', responsibilities: ['Tested software', ['PRIVATE']] }],
    projects: [{ name: 'Demo', stack: ['CSS', { value: 'PRIVATE' }], evidence: 'PRIVATE' }],
    education: [{ course: 'Design', notes: 'PRIVATE' }],
    skills: ['CSS', ' CSS ', { name: 'PRIVATE' }], english: 'Advanced', spanish: { notes: 'PRIVATE' },
  });
  assert.doesNotMatch(JSON.stringify(profile), /PRIVATE/);
  assert.equal(profile.location, 'Recife, Brazil');
  assert.deepEqual(profile.links, ['https://example.org']);
  assert.deepEqual(profile.experience[0].responsibilities, ['Tested software']);
  assert.deepEqual(profile.projects[0].stack, ['CSS']);
  assert.deepEqual(profile.skills, ['CSS']);
  assert.deepEqual(profile.languages, ['English · Advanced']);
});

test('missing sections stay empty without sample content', () => {
  const profile = parseProfile({ ...base, experience: [null], projects: 'missing' });
  assert.equal(profile.name, '');
  assert.deepEqual(profile.experience, []);
  assert.deepEqual(profile.projects, []);
});

test('the PDF draft uses the saved skill groups and language level', () => {
  const draft = draftFrom({ ...base, groups: { frontend: ['Old'] }, english: 'Fluent',
    skill_groups: [{ label: 'Tools', items: ['Docker', 'Docker', 'Git'] }] });
  assert.deepEqual(draft.groups, [{ label: 'Tools', items: ['Docker', 'Git'] }]);
  assert.equal(draft.languages, 'English (fluent)');
});
