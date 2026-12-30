import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Document from '../../app/cv/document';
import type { DocumentInput, PrintInput } from './builder';
import './print.css';

function Cover({ draft, cover, locale }: PrintInput) {
  const pt = locale === 'pt-BR';
  return <article id="cover">
    <div className="letterhead">
      <div className="ornament" aria-hidden="true">
        <svg viewBox="0 0 52 44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M5 17 26 3l21 14v22H5z" fill="#f5f7fa"/>
          <path d="M11 21V8h30v13L26 31z" fill="white"/>
          <path d="M5 17 26 31l21-14v22H5z" fill="#eaf1f5"/>
          <path d="M5 39 22 27.5m8 0L47 39"/>
          <path d="M26 11c.7 4.4 2.6 6.3 7 7-4.4.7-6.3 2.6-7 7-.7-4.4-2.6-6.3-7-7 4.4-.7 6.3-2.6 7-7Z"
            fill="#b07b40" stroke="none"/>
        </svg>
      </div>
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
export function mount(input: DocumentInput) {
  document.documentElement.lang = input.locale;
  const root = createRoot(document.getElementById('root')!);
  flushSync(() => root.render(<>
    {input.cover && <Cover {...input}/>}
    <Document draft={input.draft} zoom={100}/>
  </>));
  if (!input.cover) return true;
  const page = document.getElementById('cover')!;
  for (const density of ['compact', 'dense', 'extended']) {
    if (page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth) break;
    page.className = density;
  }
  return page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth;
}
