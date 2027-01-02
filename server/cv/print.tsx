import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ArrowDown } from 'lucide-react';
import Document, { DocumentMasthead } from '../../app/cv/document';
import theme from '../../app/cv/cv.module.css';
import type { DocumentInput, PrintInput } from './builder';
import './print.css';

const cvStart = 'cv-start';

export type PrintOptions = { coverOnly?: boolean };

function Cover({ draft, cover, locale, includeCv }: PrintInput & { includeCv: boolean }) {
  const pt = locale === 'pt-BR';
  return <article id="cover" className={theme.documentTheme}>
    <DocumentMasthead draft={draft} letter/>
    <div className="letterhead">
      <div className="letter-title">
        <h1>{pt ? 'Carta de apresentação' : 'Cover letter'}</h1>
        {includeCv && <a className="cv-jump" href={new URL('#' + cvStart, document.URL).href}>
          {pt ? 'Currículo' : 'CV'} <ArrowDown size={14} aria-hidden="true"/>
        </a>}
      </div>
      <div className="position">{cover.position}</div>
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
    {cover.job_description && <aside aria-labelledby="job-posting-heading">
      <h2 className="kicker" id="job-posting-heading">{pt ? 'Trecho do anúncio da vaga' : 'Job posting excerpt'}</h2>
      <div>{cover.job_description}</div>
    </aside>}
  </article>;
}

// The editor owns all CV markup, styles, and pagination after the cover.
export async function mount(input: DocumentInput, { coverOnly = false }: PrintOptions = {}) {
  const includeCv = !input.cover || !coverOnly;
  document.documentElement.lang = input.locale;
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<>
    {input.cover && <Cover {...input} includeCv={includeCv}/>}
    {includeCv && <Document draft={input.draft} zoom={100} id={input.cover ? cvStart : undefined}/>}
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
