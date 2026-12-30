// Run with node --import tsx tests/cv-pdf.smoke.ts in a browser-enabled workspace.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createApi } from '../server/cv/api';
import { renderPdf } from '../server/cv/pdf';
import { draftFrom } from '../app/cv/draft';

const id = '11111111-1111-4111-8111-111111111111';
const updated_at = '2026-05-12T12:00:00Z';
const base = {
  version: 1, updated_at, name: 'Alex Rivera', portfolio: 'https://portfolio.example.org',
  linkedin: 'https://linkedin.example.org/alex', github: 'https://code.example.org/alex',
  summary: 'I build accessible interfaces for public transit. I work with riders and dispatchers to make trip planning and service alerts easier to use.',
  skills: ['CSS', 'HTML', 'React', 'TypeScript', 'PostgreSQL', 'Node.js', 'Git'],
  education: [{ course: 'Software Engineering', institution: 'Northshore College', period: '2022–2025' }],
  experience: [{ role: 'Frontend Developer', period: '2025–Present', employer: 'Northshore Transit',
    responsibilities: ['Designed keyboard navigation for route maps and tested it with screen reader users.',
      'Built a shared set of React components for bus arrival times and service alerts.'] }],
  projects: [
    { name: 'Route Finder', description: 'I built an accessible trip planner that lets riders compare routes by walking distance, transfers and travel time.', stack: ['React', 'TypeScript'] },
    { name: 'Service Board', description: 'A dashboard for tracking cancellations and rerouting buses.', stack: ['Node.js', 'PostgreSQL'] },
  ],
};
const editor = {
  ...base, headline: 'Frontend Developer | Accessibility', email: 'alex@example.org', phone: '+1 202 555 0100',
  groups: { frontend: ['CSS', 'HTML', 'React'], programming: ['TypeScript'], databases: ['PostgreSQL'], backend: ['Node.js'], tools: ['Git'] },
  projects: base.projects.map((p, i) => ({ ...p, url: 'https://projects.example.org/' + i,
    responsibilities: i ? ['Designed a compact view for staff working across multiple bus depots.'] :
      ['Added live departure estimates and step-free filters.', 'Tested navigation with keyboard users.'] })),
};
const job = { id, updated_at, importance: 5, position: 'Frontend Developer', company: 'Cityline Mobility',
  requirements: 'React, accessibility, TypeScript',
  description: 'Build accessible, responsive trip planning tools with React and TypeScript. Work with our design team to make travel information easy to use for riders across the city.' };
const body = { application_id: id, job_revision: updated_at, profile_revision: updated_at, locale: 'en',
  customization: {
    skill_order: ['React', 'TypeScript'], skill_badges: ['React', 'TypeScript', 'CSS'],
    project_order: [], experience_order: [], achievement_order: [],
    cover_letter: { opening: 0, evidence: ['profile.projects.0.description', 'profile.experience.0.responsibilities.0'], closing: 0 },
  } };

async function run() {
  const api = createApi(':memory:', {
    authenticate: async () => ({ owner: 'synthetic', getJob: async () => job,
      getProfile: async () => base, getEditor: async () => editor }),
    render: async input => {
      try { return await renderPdf(input); }
      catch (error) { console.error(error); throw error; }
    },
  });
  try {
    mkdirSync('test-results/cv-pdf', { recursive: true });
    const plain = await renderPdf({ draft: { ...draftFrom(editor), photo: '' }, locale: 'en' });
    writeFileSync('test-results/cv-pdf/cv-only.pdf', plain);
    for (const scenario of ['standard', 'short-letter', 'long-letter', 'overflow']) {
      const payload = structuredClone(body);
      const original = { ...job };
      if (scenario === 'short-letter') {
        job.description = job.requirements = '';
        payload.customization.skill_badges = [];
        payload.customization.cover_letter.evidence = [];
      }
      if (scenario === 'long-letter') {
        job.position = 'Frontend Developer for Accessible Transportation and Passenger Information Systems';
        job.company = 'Cityline Mobility and Regional Transit Services';
        job.description += ' Collaborate with transit agencies to improve route maps and real-time alerts across several networks. Test the experience on mobile and desktop, and document accessibility decisions for the team.';
        payload.customization.skill_badges = base.skills.slice(0, 6);
      }
      if (scenario === 'overflow') {
        base.experience[0].responsibilities.push(...Array.from({ length: 55 }, (_, i) =>
          'Checkpoint ' + String(i + 1).padStart(2, '0') + ' tested connections across several rail stations and bus routes.'));
      }
      const res = await api.handle(new Request('http://localhost/v1/cv/customize', {
        method: 'POST', headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json', 'Idempotency-Key': scenario },
        body: JSON.stringify(payload),
      }));
      Object.assign(job, original);
      if (!res.ok) throw new Error(await res.text());
      assert.equal(res.headers.get('Content-Type'), 'application/pdf');
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
      writeFileSync('test-results/cv-pdf/' + scenario + '.pdf', bytes);
    }
  } finally { api.close(); }
}
void run();
