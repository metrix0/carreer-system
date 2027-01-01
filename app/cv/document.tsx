import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Github, Globe2, Linkedin, Mail, Phone } from 'lucide-react';
import { webLink, type Draft } from './draft';
import { renderSummary } from './markdown';
import s from './cv.module.css';

const label = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

function Link({url, children}: {url: string; children?: React.ReactNode}) {
  const href = webLink(url);
  const content = children || label(url);
  return href ? <a href={href} target="_blank" rel="noreferrer">{content}</a> : <>{content}</>;
}

function Introduction({d}: {d: Draft}) {
  const pt = d.locale === 'pt';
  const [failed, setFailed] = useState('');
  return <>
    <div className={s.identity}>
      {d.photo && d.photo !== failed && <img src={d.photo} referrerPolicy="no-referrer" alt="" onError={() => setFailed(d.photo)}/>}
      <div className={s.name}>{d.name}{d.flag && <svg viewBox="0 0 28 20" role="img" aria-label={pt ? 'Brasil' : 'Brazil'}>
        <rect width="28" height="20" fill="#009739"/><path fill="#ffdf00" d="M2 10 14 2 26 10 14 18Z"/>
        <circle cx="14" cy="10" r="5" fill="#002776"/><path stroke="white" fill="none" d="M9 8Q15 8 18 12"/>
      </svg>}</div>
      <div className={s.headline}>{d.headline}</div>
      <div className={s.contact}>
        {d.phone && <span><Phone/>{d.phone}</span>}
        {d.portfolio && <span><Globe2/><Link url={d.portfolio}/></span>}
        {d.linkedin && <span><Linkedin/><Link url={d.linkedin}>LinkedIn</Link></span>}
        {d.github && <span><Github/><Link url={d.github}>GitHub</Link></span>}
        {d.email && <span><Mail/>{d.email}</span>}
        {d.languages && <span>{d.languages}</span>}
      </div>
    </div>
    {d.summary.trim() && <div className={s.summary} dangerouslySetInnerHTML={{__html: renderSummary(d.summary)}}/>}
  </>;
}

function Qualifications({d}: {d: Draft}) {
  const pt = d.locale === 'pt';
  return (
    <div className={s.qualifications}>
      <div>
        <div className={s.band}>{pt ? 'Competências técnicas' : 'Technical skills'}</div>
        {d.groups.map(({label, items}, i) => items.some(Boolean) &&
          <div key={i} className={s.skills}>{label && <strong>{label}: </strong>}{items.filter(Boolean).join(', ')}</div>)}
      </div>
      <div>
        <div className={s.band}>{pt ? 'Formação' : 'Education'}</div>
        {d.education.map(({course, institution, period}, i) => <div className={s.study} key={i}>
          {period && <div className={s.period}>{period}</div>}
          <strong>{course}</strong>
          <div>{institution}</div>
        </div>)}
        {d.grade && <div className={s.extra}>{d.grade}</div>}
      </div>
    </div>
  );
}

function Bullets({text}: {text: string}) {
  return text.split('\n').filter(line => line.trim()).map((line, i) =>
    <div className={s.bullet} key={i}>{line.replace(/^\s*•\s*/, '')}</div>);
}

function History({d}: {d: Draft}) {
  const links = [d.portfolio, d.linkedin, d.github].filter(Boolean);
  return <>
    <div className={s.band}>{d.locale === 'pt' ? 'Experiência' : 'Experience'}</div>
    {d.experience.map((job, i) => <div key={i} className={s.entry}>
      <div className={s.position}>
        <div><strong>{job.role}</strong>{job.employer && <span>{job.role && '  ·  '}{job.employer}</span>}</div>
        <div className={s.period}>{job.period}</div>
      </div>
      <Bullets text={job.details}/>
      {job.stack && <div className={s.stack}>{job.stack}</div>}
      {job.integrations && <div className={s.stack}>{d.locale==='pt'?'Integrações: ':'Integrations: '}{job.integrations}</div>}
    </div>)}
    {d.projects.length > 0 && <div className={s.band}>{d.locale === 'pt' ? 'Projetos' : 'Projects'}</div>}
    {d.projects.map((project, i) => <div key={i} className={s.entry}>
      <div className={s.project}><strong><Link url={project.url}>{project.name}</Link></strong>
        {project.description && (project.name ? ' — ' : '') + project.description}</div>
      <Bullets text={project.details}/>
      {project.metric&&<Bullets text={project.metric}/>}
      {project.stack && <div className={s.stack}>{project.stack}</div>}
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
    const measure = () => {
      if (!node.clientWidth) return; // The phone editor hides the preview.
      const pages = Math.max(1, Math.ceil((node.scrollWidth - 1) / node.clientWidth));
      setCount(pages);
      onCount(pages);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [d, onCount]);
  const content = section === 'experience' ? <><Introduction d={d}/><History d={d}/></> : <Qualifications d={d}/>;
  return Array.from({length: count}, (_, i) =>
    <div className={s.frame} key={i} data-page={first+i} data-cv-section={section} style={{width: 816*scale, height: 1056*scale}}>
      <article className={s.sheet} aria-label={`${d.locale === 'pt' ? 'Página' : 'Page'} ${first+i}`} style={{transform: 'scale('+scale+')'}}>
        <div className={s.window}>
          <div className={s.flow} ref={i === 0 ? flow : undefined} style={{transform: 'translateX(-'+i*100+'%)'}}>
            {content}
          </div>
        </div>
      </article>
    </div>);
}

export default function Document({draft, zoom}: {draft: Draft; zoom: number}) {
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
  return <div className={s.viewer} ref={viewer} lang={draft.locale} aria-label="CV pages" tabIndex={0}>
    <Sheets d={draft} first={1} scale={scale} section="experience" onCount={setExperiencePages}/>
    <Sheets d={draft} first={1 + experiencePages} scale={scale} section="qualifications" onCount={setQualificationsPages}/>
    <span className={s.end}>{experiencePages + qualificationsPages} {draft.locale === 'pt' ? 'páginas' : 'pages'} · US Letter</span>
  </div>;
}
