import { useState } from 'react';
import {
  BriefcaseBusiness, ChevronDown, CodeXml, Database, Download, FilePlus2,
  FileText, FolderOpen, GraduationCap, Languages, Minus, Plus, RefreshCw,
  SlidersHorizontal, UserRound,
} from 'lucide-react';
import type { applicationContext, Profile } from './profile';
import styles from './cv.module.css';

type Props = {
  profile: Profile;
  context: ReturnType<typeof applicationContext>;
  refresh: () => void;
};

export default function Preview({ profile, context, refresh }: Props) {
  const [zoom, setZoom] = useState(100);
  const { name, location, links, summary, experience, projects, education, skills, languages } = profile;
  const sections = [
    { label: 'Profile', icon: UserRound, items: [name, location, ...links, summary].filter(Boolean) },
    { label: 'Experience', icon: BriefcaseBusiness, items: experience.map(job =>
      [job.role, job.employer, job.period].filter(Boolean).join(' · ')) },
    { label: 'Projects', icon: FolderOpen, items: projects.map(item => item.name) },
    { label: 'Education', icon: GraduationCap, items: education.map(item =>
      [item.course, item.institution, item.period].filter(Boolean).join(' · ')) },
    { label: 'Skills', icon: CodeXml, items: skills },
    { label: 'Languages', icon: Languages, items: languages },
  ];
  const updated = new Date(profile.updatedAt).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo',
  });

  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>CV preview</h1>
          <p>Read-only preview from Candidate Knowledge.</p>
        </div>
        <div className={styles.actions}>
          <button disabled><SlidersHorizontal size={15}/> Customize</button>
          <button disabled><FilePlus2 size={15}/> Generate</button>
          <button disabled><Download size={15}/> Export</button>
        </div>
      </div>
      {(context.invalid || context.id) && <p className={styles.notice}>
        {context.invalid ? 'Invalid application ID.' : 'Application tailoring is disabled.'} Showing the general profile.
      </p>}
      <div className={styles.layout}>
        <aside className={styles.panel} aria-label="Profile details">
          <div className={styles.bar}>
            <h2>Profile details</h2>
            <button aria-label="Refresh profile" title="Refresh profile" onClick={refresh}><RefreshCw size={16}/></button>
          </div>
          <div className={styles.source}>
            <Database size={18}/>
            <div><strong>Candidate Knowledge</strong><p>Updated {updated}</p></div>
          </div>
          {sections.map(({ label, icon: Icon, items }, index) => (
            <details key={label} open={index === 0} className={styles.detail}>
              <summary><Icon size={17}/>{label}<span>{items.length}</span><ChevronDown size={15}/></summary>
              <ul>{items.length ? items.map((item, i) => <li key={i}>{item}</li>) : <li>No details available</li>}</ul>
            </details>
          ))}
        </aside>

        <section className={styles.panel} aria-label="Document preview">
          <div className={styles.bar}>
            <h2><FileText size={17}/> Preview</h2>
            <div className={styles.zoom}>
              <button aria-label="Zoom out" disabled={zoom <= 80} onClick={() => setZoom(zoom - 10)}><Minus size={15}/></button>
              <button aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
              <button aria-label="Zoom in" disabled={zoom >= 150} onClick={() => setZoom(zoom + 10)}><Plus size={15}/></button>
            </div>
          </div>
          <div className={styles.canvas}>
            <article className={styles.paper} style={{ fontSize: zoom + '%' }}>
              {!sections.some(section => section.items.length) &&
                <p>No CV details are available in Candidate Knowledge yet.</p>}
              {name && <h2>{name}</h2>}
              {(location || links.length > 0) && <p className={styles.contact}>
                {[location, ...links.map(link => link.replace(/^https?:\/\/(www\.)?/i, ''))].filter(Boolean).join('   ·   ')}
              </p>}
              {summary && <><h3>Profile</h3><p>{summary}</p></>}
              {experience.length > 0 && <h3>Experience</h3>}
              {experience.map((job, i) => <div key={i}>
                <h4>{[job.role, job.employer].filter(Boolean).join(' — ')}<span>{job.period}</span></h4>
                {job.responsibilities.length > 0 && <ul>
                  {job.responsibilities.map((line, j) => <li key={j}>{line}</li>)}
                </ul>}
              </div>)}
              {projects.length > 0 && <h3>Projects</h3>}
              {projects.map((project, i) => <div key={i}>
                <h4>{project.name}</h4>
                <p>{project.description}</p>
                <p className={styles.stack}>{project.stack.join(' · ')}</p>
              </div>)}
              {education.length > 0 && <h3>Education</h3>}
              {education.map((study, i) => <div key={i}>
                <h4>{[study.course, study.institution].filter(Boolean).join(' — ')}<span>{study.period}</span></h4>
              </div>)}
              {skills.length > 0 && <><h3>Skills</h3><p>{skills.join(', ')}</p></>}
              {languages.length > 0 && <><h3>Languages</h3><p>{languages.join('   /   ')}</p></>}
            </article>
          </div>
        </section>
      </div>
    </>
  );
}
