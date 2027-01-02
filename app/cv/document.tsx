import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Github, Globe2, Linkedin, Mail, Phone } from 'lucide-react';
import { currentEducationHeading, webLink, draftPeriod, type Draft } from './draft';
import { renderCvSummary } from './markdown';
import s from './cv.module.css';

const label = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

function Link({url, children}: {url: string; children?: React.ReactNode}) {
  const href = webLink(url);
  const content = children || label(url);
  return href ? <a href={href} target="_blank" rel="noreferrer">{content}</a> : <>{content}</>;
}

export function DocumentMasthead({draft: d, letter = false}: {draft: Draft; letter?: boolean}) {
  const pt = d.locale === 'pt';
  const [failed, setFailed] = useState('');
  const photo = !letter && !!d.photo && d.photo !== failed;
  const Name = letter ? 'div' : 'h1';
  const headline = d.headline.filter(Boolean).join(' | ');
  const education = letter ? undefined : currentEducationHeading(d);
  const website = d.portfolio && <span><Globe2/><Link url={d.portfolio}/></span>;
  const details = <>
    {photo && <img src={d.photo} referrerPolicy="no-referrer" alt="" onError={() => setFailed(d.photo)}/>}
    <Name className={s.name}><span>{d.name}</span>{!letter && d.flag && <svg viewBox="0 0 28 20" role="img" aria-label={pt ? 'Brasil' : 'Brazil'}>
      <rect width="28" height="20" fill="#009739"/><path fill="#ffdf00" d="M2 10 14 2 26 10 14 18Z"/>
      <circle cx="14" cy="10" r="5" fill="#002776"/><path stroke="white" fill="none" d="M9 8Q15 8 18 12"/>
    </svg>}</Name>
    {(headline || education) && <div className={s.headline}>
      {headline}{education && <span className={s.headlineEducation}>{headline && ' · '}{education.text}</span>}
    </div>}
    <div className={s.contact}>
      {!letter && d.languages && <strong>{d.languages}</strong>}
      {d.email && <span><Mail/>{d.email}</span>}
      {d.phone && <span><Phone/>{d.phone}</span>}
      {!letter && website}
      {d.linkedin && <span><Linkedin/><Link url={d.linkedin}>LinkedIn</Link></span>}
      {d.github && <span><Github/><Link url={d.github}>GitHub</Link></span>}
    </div>
  </>;

  return <header className={s.masthead} data-photo={photo} data-letter={letter}>
    {letter ? <>
      <div className={s.letterIdentity}>{details}</div>
      {website && <div className={s.contact + ' ' + s.letterWebsite}>{website}</div>}
    </> : details}
  </header>;
}

function Introduction({d}: {d: Draft}) {
  const { lead, body } = renderCvSummary(d.summary);
  return <>
    <DocumentMasthead draft={d}/>
    {(lead.length > 0 || body.length > 0) && <div className={s.summary}>
      {lead.length > 0 && <div className={s.summaryLead}>
        {lead.map((html,i)=><div key={i} className={s.summaryRow} dangerouslySetInnerHTML={{__html:html}}/>)}
      </div>}
      {body.length > 0 && <div className={s.summaryBody}>
        {body.map((html,i)=><div key={i} className={s.summaryRow} dangerouslySetInnerHTML={{__html:html}}/>)}
      </div>}
    </div>}
  </>;
}

function Qualifications({d}: {d: Draft}) {
  const pt = d.locale === 'pt';
  return <div className={s.qualifications}>
    <div className={s.continuation}><strong>{d.name}</strong>{d.headline.some(Boolean) && <span>{d.headline.filter(Boolean).join(' | ')}</span>}</div>
    <section>
      <h2 className={s.band}>{pt ? 'Competências técnicas' : 'Technical skills'}</h2>
      <dl className={s.skillsList}>
        {d.groups.map(({label, items}, i) => items.some(Boolean) &&
          <div key={i} className={s.skills}><dt>{label}</dt><dd>{items.filter(Boolean).join(', ')}</dd></div>)}
      </dl>
    </section>
    <section>
      <h2 className={s.band}>{pt ? 'Formação' : 'Education'}</h2>
      {d.education.map(({course, institution, dates}, i) => <div className={s.study} key={i}>
        <div>
          <strong>{course}</strong>
          <div>{institution}</div>
        </div>
        {draftPeriod(dates,d.locale) && <div className={s.period}>{draftPeriod(dates,d.locale)}</div>}
      </div>)}
      {d.grade && <div className={s.extra}>{d.grade}</div>}
    </section>
  </div>;
}

function Bullets({items}: {items: string[]}) {
  return items.filter(line => line.trim()).map((line, i) =>
    <div className={s.bullet} key={i}>{line.replace(/^\s*•\s*/, '')}</div>);
}

function History({d}: {d: Draft}) {
  const links = [d.portfolio, d.linkedin, d.github].filter(Boolean);
  return <>
    <h2 className={s.band}>{d.locale === 'pt' ? 'Experiência' : 'Experience'}</h2>
    {d.experience.map((job, i) => <div key={i} className={s.entry}>
      <div className={s.position}>
        <div className={s.positionTitle}><strong>{job.employer || job.role}</strong>{job.employer && job.role && <span>{job.role}</span>}</div>
        <div className={s.period}>{draftPeriod(job.dates,d.locale)}</div>
      </div>
      <Bullets items={job.responsibilities}/>
      {job.stack?.some(Boolean) && <div className={s.stack}>{job.stack.filter(Boolean).join(', ')}</div>}
      {job.integrations?.some(Boolean) && <div className={s.stack}>{d.locale==='pt'?'Integrações: ':'Integrations: '}{job.integrations.filter(Boolean).join(', ')}</div>}
    </div>)}
    {d.projects.length > 0 && <h2 className={s.band}>{d.locale === 'pt' ? 'Projetos' : 'Projects'}</h2>}
    {d.projects.map((project, i) => <div key={i} className={s.entry}>
      <div className={s.project}><strong><Link url={project.url}>{project.name}</Link></strong>
        {project.description && (project.name ? ' — ' : '') + project.description}</div>
      <Bullets items={project.responsibilities}/>
      {project.metric&&<Bullets items={[project.metric]}/>}
      {project.stack.some(Boolean) && <div className={s.stack}>{project.stack.filter(Boolean).join(', ')}</div>}
    </div>)}
    {d.projects.length > 0 && links.length > 0 && d.footer && <div className={s.footer}>{d.footer} {links.map((url, i) =>
      <Fragment key={i}>{i === 0 ? '' : i === links.length - 1 ? (d.locale === 'pt' ? ' ou ' : ' or ') : ', '}<Link url={url}/></Fragment>)}</div>}
  </>;
}

// Each CSS column is one printable area. The browser breaks between lines and
// keeps headings together. Zoom scales the finished Letter page, never its text flow.
function Sheets({d, first, scale, section, onCount}: {
  d: Draft; first: number; scale: number; section: 'experience' | 'qualifications'; onCount: (value: number) => void;
}) {
  const flow = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(1);
  useLayoutEffect(() => {
    const node = flow.current!;
    let active = true;
    const measure = () => {
      if (!active || !node.clientWidth) return; // The phone editor hides the preview.
      const pages = Math.max(1, Math.ceil((node.scrollWidth - 1) / node.clientWidth));
      setCount(pages);
      onCount(pages);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    void document.fonts.ready.then(measure);
    return () => { active = false; observer.disconnect(); };
  }, [d, onCount]);
  const content = section === 'experience' ? <><Introduction d={d}/><History d={d}/></> : <Qualifications d={d}/>;
  return Array.from({length: count}, (_, i) =>
    <div className={s.frame} key={i} data-page={first+i} data-cv-section={section} style={{width: 816*scale, height: 1056*scale}}>
      <article className={s.sheet + ' ' + s.documentTheme} aria-label={`${d.locale === 'pt' ? 'Página' : 'Page'} ${first+i}`} style={{transform: 'scale('+scale+')'}}>
        <div className={s.window}>
          <div className={s.flow} ref={i === 0 ? flow : undefined} style={{transform: 'translateX(-'+i*100+'%)'}}>
            {content}
          </div>
        </div>
      </article>
    </div>);
}

export default function Document({draft, zoom, id}: {draft: Draft; zoom: number; id?: string}) {
  const viewer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(816);
  const [experiencePages, setExperiencePages] = useState(1);
  const [qualificationsPages, setQualificationsPages] = useState(1);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(viewer.current!);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, Math.max(0.25, width/816)) * zoom / 100;
  return <div id={id} className={s.viewer} ref={viewer} lang={draft.locale} aria-label="CV pages" tabIndex={0}>
    <Sheets d={draft} first={1} scale={scale} section="experience" onCount={setExperiencePages}/>
    <Sheets d={draft} first={1 + experiencePages} scale={scale} section="qualifications" onCount={setQualificationsPages}/>
    <span className={s.end}>{experiencePages + qualificationsPages} {draft.locale === 'pt' ? 'páginas' : 'pages'} · US Letter</span>
  </div>;
}
