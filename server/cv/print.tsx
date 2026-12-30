import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Document from '../../app/cv/document';
import type { PrintInput } from './builder';
import './print.css';

function Cover({ draft, cover, locale }: PrintInput) {
  const pt = locale === 'pt-BR';
  return <article id="cover">
    <div className="masthead">
      <strong>{draft.name}</strong>
      <span>{pt ? 'Carta de apresentação' : 'Cover letter'}</span>
    </div>
    <h1>{cover.position}</h1>
    <div className="company">{cover.company}</div>
    {cover.skill_badges.length > 0 && <ul>
      {cover.skill_badges.map(skill => <li key={skill}>{skill}</li>)}
    </ul>}
    <section>
      <p>{pt ? 'Olá, equipe de recrutamento,' : 'Dear hiring team,'}</p>
      {cover.paragraphs.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      <p>{pt ? 'Atenciosamente,' : 'Best regards,'}<br/><strong>{draft.name}</strong></p>
    </section>
    {cover.job_description && <aside>
      <strong>{pt ? 'Trecho da descrição da vaga' : 'From the job posting'}</strong>
      <div>{cover.job_description}</div>
    </aside>}
  </article>;
}

// The editor owns all CV markup, styles, and pagination after the cover.
export function mount(input: PrintInput) {
  document.documentElement.lang = input.locale;
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<>
    <Cover {...input}/>
    <Document draft={input.draft} zoom={100}/>
  </>));
  const page = document.getElementById('cover')!;
  for (const density of ['compact', 'dense']) {
    if (page.scrollHeight <= page.clientHeight) break;
    page.className = density;
  }
  return page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth;
}
