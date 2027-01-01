import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Document, { DocumentMasthead } from '../../app/cv/document';
import theme from '../../app/cv/cv.module.css';
import type { DocumentInput, PrintInput } from './builder';
import './print.css';

function Cover({ draft, cover, locale }: PrintInput) {
  const pt = locale === 'pt-BR';
  return <article id="cover" className={theme.documentTheme}>
    <DocumentMasthead draft={draft} letter/>
    <div className="letterhead">
      <div className="kicker">{pt ? 'Carta de apresentação' : 'Cover letter'}</div>
      <h1>{cover.position}</h1>
      <div className="company">{cover.company}</div>
      {cover.skill_badges.length > 0 && <ul>
        {cover.skill_badges.map(skill => <li key={skill}>{skill}</li>)}
      </ul>}
    </div>
    <section>
      <p>{pt ? 'Olá, equipe de recrutamento,' : 'Dear hiring team,'}</p>
      {cover.paragraphs.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      <p className="signoff">{pt ? 'Atenciosamente,' : 'Best regards,'}<span>{draft.name}</span></p>
    </section>
    {cover.job_description && <aside>
      <strong className="kicker">{pt ? 'Trecho da descrição da vaga' : 'From the job posting'}</strong>
      <div>{cover.job_description}</div>
    </aside>}
  </article>;
}

// The editor owns all CV markup, styles, and pagination after the cover.
export async function mount(input: DocumentInput) {
  document.documentElement.lang = input.locale;
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<>
    {input.cover && <Cover {...input}/>}
    <Document draft={input.draft} zoom={100}/>
  </>));
  await document.fonts.ready;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (!input.cover) return true;
  const page = document.getElementById('cover')!;
  for (const density of ['compact', 'dense', 'extended']) {
    if (page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth) break;
    page.dataset.density = density;
  }
  return page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth;
}
