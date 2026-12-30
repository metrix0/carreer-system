import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationContext, parseProfile } from '../app/cv/profile';

const base = { version: 1, updated_at: '2026-05-12T12:00:00Z' };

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
