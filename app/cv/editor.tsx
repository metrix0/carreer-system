import { useRef, useState, type ReactNode } from 'react';
import {
  Bold, Italic, Link2, BriefcaseBusiness, Camera, ChevronDown, CodeXml, Database, FolderOpen, GraduationCap,
  Plus, Trash2, UserRound, X, type LucideIcon,
} from 'lucide-react';
import type { Draft } from './draft';
import { Language, usePortuguese } from './language';
import { Handle } from './handle';
import { moveSkill, reorder } from './order';
import s from './cv.module.css';

function Section({title, icon: Icon, count, children, open, onOpen}: {
  title: string; icon: LucideIcon; count?: number; children: ReactNode; open?: boolean; onOpen: () => void;
}) {
  const [expanded, setExpanded] = useState(open ?? false);
  return <details open={expanded} className={s.section}>
    <summary onClick={event => {
      event.preventDefault();
      setExpanded(!expanded);
      if (!expanded) onOpen();
    }}><Icon size={16}/>{title}{count !== undefined && <small>{count}</small>}<ChevronDown size={15}/></summary>
    <div className={s.fields}>{children}</div>
  </details>;
}

const sourceHint = 'cv-knowledge-source';

function KnowledgeBadge({compact = false}: {compact?: boolean}) {
  const label = usePortuguese() ? 'Do Knowledge' : 'From Knowledge';
  if (compact) return <Database size={12} className={s.skillSource} aria-hidden="true" data-knowledge-source>
    <title>{label}</title>
  </Database>;
  return <span className={s.knowledgeBadge} aria-hidden="true" data-knowledge-source>
    <Database size={11}/>{label}
  </span>;
}

function Field({label, value, change, rows, fromKnowledge}: {
  label: string; value: string; change: (value: string) => void; rows?: number; fromKnowledge?: boolean;
}) {
  const description = fromKnowledge ? sourceHint : undefined;
  return <label className={s.field}>
    <span className={s.fieldLabel}>{label}{fromKnowledge && <KnowledgeBadge/>}</span>
    {rows ? <textarea rows={rows} value={value} aria-describedby={description} onChange={e => change(e.target.value)}/> :
      <input value={value} aria-describedby={description} onChange={e => change(e.target.value)}/>}
  </label>;
}

function Summary({value, change, fromKnowledge}: {value: string; change: (text: string) => void; fromKnowledge: boolean}) {
  const pt = usePortuguese();
  const area = useRef<HTMLTextAreaElement>(null);
  const formats = [
    {key:'b', icon:Bold, title:pt ? 'Negrito' : 'Bold', left:'**', right:'**'},
    {key:'i', icon:Italic, title:pt ? 'Itálico' : 'Italic', left:'*', right:'*'},
    {key:'k', icon:Link2, title:'Link', left:'[', right:'](https://)'},
  ];
  function format({left, right, key}: typeof formats[number]) {
    const field = area.current!;
    const start = field.selectionStart, end = field.selectionEnd;
    const selected = value.slice(start, end);
    const before = value.slice(0, start), after = value.slice(end);
    const unwrap = key !== 'k' && before.endsWith(left) && after.startsWith(right);
    change(unwrap ? before.slice(0, -left.length) + selected + after.slice(right.length)
      : before + left + selected + right + after);
    const offset = unwrap ? -left.length : left.length;
    const urlStart = end + left.length + right.indexOf('https://');
    field.focus();
    requestAnimationFrame(() => {
      if (key === 'k' && selected) field.setSelectionRange(urlStart, urlStart + 'https://'.length);
      else field.setSelectionRange(start + offset, end + offset);
    });
  }
  return <div className={s.field}>
    <div className={s.format}>
      <label className={s.fieldLabel} htmlFor="cv-summary">{pt ? 'Resumo' : 'Summary'}{fromKnowledge && <KnowledgeBadge/>}</label>
      <span>Markdown</span>
      {formats.map(f => <button key={f.key} type="button" aria-label={f.title}
        title={f.title + ' (Ctrl+' + f.key.toUpperCase() + ')'}
        onMouseDown={e => e.preventDefault()} onClick={() => format(f)}><f.icon size={14}/></button>)}
    </div>
    <textarea ref={area} id="cv-summary" rows={4} value={value} aria-describedby={fromKnowledge ? sourceHint : undefined} onChange={e => change(e.target.value)}
      onKeyDown={e => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        const f = formats.find(f => f.key === e.key.toLowerCase());
        if (f) { e.preventDefault(); format(f); }
      }}/>
  </div>;
}

function Rows<T>({items, noun, empty, update, children, name}: {
  items: T[]; noun: string; empty: T; update: (items: T[]) => void; name: (item: T) => string;
  children: (item: T, patch: (change: Partial<T>) => void, index: number) => ReactNode;
}) {
  const pt = usePortuguese();
  const itemLabel = pt ? ({category:'categoria', education:'formação', job:'experiência', project:'projeto'}[noun] ?? noun) : noun;
  const remove = (pt ? 'Remover ' : 'Remove ') + itemLabel;
  const container = useRef<HTMLDivElement>(null);
  return <div data-sort={noun} ref={container} className={s.list}>
    {items.map((item, i) => <div className={s.row} key={i} data-item={noun} data-index={i}>
      <Handle label={name(item) || itemLabel} index={i} size={items.length} move={to => update(reorder(items,i,to))}/>
      <div className={s.body}>{children(item, patch => update(items.map((v, j) => i === j ? {...v, ...patch} : v)), i)}</div>
      <button type="button" className={s.remove} title={remove} aria-label={`${remove} ${i+1}`}
        onClick={() => update(items.filter((_, j) => j !== i))}><Trash2 size={14}/></button>
    </div>)}
    <button className={s.add} onClick={() => {
      update([...items, empty]);
      requestAnimationFrame(() => container.current?.children[items.length]?.querySelector('input')?.focus());
    }}><Plus size={14}/> {pt ? 'Adicionar' : 'Add'} {itemLabel}</button>
  </div>;
}

function Skills({groups, index, update, knowledgeSkills}: {
  groups: Draft['groups']; index: number; update: (items: Draft['groups']) => void; knowledgeSkills: ReadonlySet<string>;
}) {
  const pt = usePortuguese();
  const { items, label } = groups[index];
  const input = useRef<HTMLInputElement>(null);
  function patch(values: Partial<Draft['groups'][number]>) {
    update(groups.map((g,i) => i === index ? {...g, ...values} : g));
  }
  function append() {
    const field = input.current!;
    const values = field.value.split(',').map(value => value.trim()).filter(Boolean);
    if (values.length) patch({ items: [...new Set([...items, ...values])] });
    field.value = '';
  }
  return <>
    <input className={s.category} aria-label={pt ? 'Categoria de habilidades' : 'Skill category'} placeholder={pt ? 'Nome da categoria' : 'Category name'} value={label}
      onChange={e => patch({ label: e.target.value })}/>
    <div className={s.chips}>
      {items.map((item, i) => {
        const fromKnowledge = knowledgeSkills.has(item);
        return <span key={i} data-item="skill" data-index={i} data-group={index}>
          <Handle label={item || (pt ? 'habilidade' : 'skill')} index={i} size={items.length} group={index}
            move={(to, group) => update(moveSkill(groups, index, i, group, to))}/>
          <input value={item} aria-label={pt ? `${label} habilidade ${i+1}` : `${label} skill ${i+1}`} size={Math.max(item.length, 2)}
            aria-describedby={fromKnowledge ? sourceHint : undefined}
            onChange={e => patch({items: items.map((v, j) => i === j ? e.target.value : v)})}/>
          {fromKnowledge && <KnowledgeBadge compact/>}
          <button className={s.remove} aria-label={pt ? `Remover ${item}` : `Remove ${item}`} onClick={() => patch({items: items.filter((_, j) => j !== i)})}><X size={12}/></button>
        </span>;
      })}
      <span className={s.newSkill} data-item="skill" data-index={items.length} data-group={index} data-end="">
        <input ref={input} aria-label={pt ? `Nova habilidade em ${label}` : `New ${label} skill`} placeholder={pt ? 'Adicionar' : 'Add skill'} size={8} onBlur={append}
          onKeyDown={e => {
            if (!e.nativeEvent.isComposing && ['Enter', ','].includes(e.key)) {
              e.preventDefault();
              append();
            }
          }}/>
        <button aria-label={pt ? `Adicionar habilidade em ${label}` : `Add skill to ${label}`} onMouseDown={e => e.preventDefault()}
          onClick={() => { append(); input.current?.focus(); }}><Plus size={14}/></button>
      </span>
    </div>
  </>;
}

function Highlights({text, change, fromKnowledge}: {text: string; change: (text: string) => void; fromKnowledge: boolean}) {
  const pt = usePortuguese();
  const lines = text.split('\n');
  const list = useRef<HTMLDivElement>(null);
  function insert(i: number) {
    const copy = [...lines];
    copy.splice(i, 0, '');
    change(copy.join('\n'));
    requestAnimationFrame(() => list.current?.querySelectorAll('textarea')[i]?.focus());
  }
  return <div className={s.highlights} data-sort="highlight" ref={list}>
    <div className={s.fieldLabel}>{pt ? 'Destaques' : 'Highlights'}{fromKnowledge && <KnowledgeBadge/>}</div>
    {lines.map((line,i) => <div key={i} data-item="highlight" data-index={i} className={s.line}>
      <Handle label={pt ? `destaque ${i+1}` : `highlight ${i+1}`} index={i} size={lines.length}
        move={to => change(reorder(lines,i,to).join('\n'))}/>
      <textarea rows={1} aria-label={pt ? `Destaque ${i+1}` : `Highlight ${i+1}`} aria-describedby={fromKnowledge ? sourceHint : undefined} placeholder={pt ? 'Adicionar uma conquista' : 'Add an achievement'} value={line}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            insert(i+1);
          }
        }} onChange={e => change(lines.map((v,j) => i === j ? e.target.value : v).join('\n'))}/>
      <button className={s.remove} aria-label={pt ? `Remover destaque ${i+1}` : `Remove highlight ${i+1}`} disabled={!text}
        onClick={() => change(lines.filter((_,j) => j !== i).join('\n'))}><X size={14}/></button>
    </div>)}
    <button className={s.add} onClick={() => insert(lines.length)}><Plus size={13}/> {pt ? 'Adicionar destaque' : 'Add highlight'}</button>
  </div>;
}

function Portrait({draft: d, change}: {draft: Draft; change: (patch: Partial<Draft>) => void}) {
  const pt = usePortuguese();
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  return <>
    <div className={s.photoTools}>
      {d.photo && d.photo !== failed
        ? <img src={d.photo} referrerPolicy="no-referrer" alt="" onError={() => setFailed(d.photo)}/>
        : <UserRound size={24}/>}
      <label className={s.choose}><Camera size={14}/>{d.photo ? (pt ? 'Trocar foto' : 'Change photo') : (pt ? 'Adicionar foto' : 'Add photo')}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 5_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
            setError(pt ? 'Escolha um JPG, PNG ou WebP de até 5 MB.' : 'Choose a JPG, PNG or WebP under 5 MB.'); return;
          }
          const reader = new FileReader();
          reader.onload = () => { setError(''); change({photo: String(reader.result)}); };
          reader.onerror = () => setError(pt ? 'Erro ao ler a foto.' : 'Cannot read this photo.');
          reader.readAsDataURL(file);
        }}/>
      </label>
      {d.photo && <button className={s.remove} aria-label={pt ? 'Remover foto' : 'Remove photo'} onClick={() => change({photo: ''})}><Trash2 size={14}/></button>}
      <label><input type="checkbox" checked={d.flag} onChange={e => change({flag: e.target.checked})}/> {pt ? 'Brasil' : 'Brazil flag'}</label>
    </div>
    {error && <span role="alert">{error}</span>}
  </>;
}

type Props = {
  draft: Draft; saved: Draft; change: (patch: Partial<Draft>) => void; jump: (section: 'experience' | 'qualifications') => void;
};

function savedRow<T extends {ref?: string}>(rows: T[], ref: string | undefined) {
  return ref ? rows.find(row => row.ref === ref) : undefined;
}

export default function Editor({draft: d, saved, change, jump}: Props) {
  const pt = d.locale === 'pt';
  const knowledgeSkills = new Set(saved.groups.flatMap(group => group.items));
  function field(key: 'name'|'headline'|'phone'|'email'|'portfolio'|'linkedin'|'github'|'languages'|'grade'|'footer', label: string, rows?: number) {
    return <Field label={label} rows={rows} value={d[key]} fromKnowledge={key !== 'footer' && !!saved[key]} change={value => change({[key]: value})}/>;
  }
  return <Language.Provider value={d.locale}><div autoCorrect="off">
    <Section title={pt ? 'Perfil' : 'Profile'} icon={UserRound} open onOpen={() => jump('experience')}>
      <Portrait key={d.locale} draft={d} change={change}/>
      {field('name',pt ? 'Nome' : 'Name')}
      {field('headline',pt ? 'Título' : 'Headline')}
      <div className={s.pair}>{field('phone',pt ? 'Telefone' : 'Phone')}{field('email','Email')}</div>
      <div className={s.pair}>{field('portfolio',pt ? 'Portfólio' : 'Portfolio')}{field('linkedin','LinkedIn')}</div>
      <div className={s.pair}>{field('github','GitHub')}{field('footer',pt ? 'Rodapé' : 'Footer label')}</div>
      <Summary value={d.summary} fromKnowledge={!!saved.summary} change={summary => change({summary})}/>
    </Section>
    <Section title={pt ? 'Experiência' : 'Experience'} icon={BriefcaseBusiness} open onOpen={() => jump('experience')} count={d.experience.length}>
      <Rows items={d.experience} noun="job" name={v => v.role} empty={{role:'',employer:'',period:'',details:''}} update={experience => change({experience})}>
        {(item, patch) => {
          const source = savedRow(saved.experience, item.ref);
          return <>
            <Field label={pt ? 'Cargo' : 'Role'} value={item.role} fromKnowledge={!!source?.role} change={role => patch({role})}/>
            <div className={s.pair}>
              <Field label={pt ? 'Empresa' : 'Employer'} value={item.employer} fromKnowledge={!!source?.employer} change={employer => patch({employer})}/>
              <Field label={pt ? 'Período' : 'Dates'} value={item.period} fromKnowledge={!!source?.period} change={period => patch({period})}/>
            </div>
            <Highlights text={item.details} fromKnowledge={!!source?.details} change={details => patch({details})}/>
            <Field label={pt ? 'Tecnologias' : 'Tech stack'} value={item.stack??''} fromKnowledge={!!source?.stack} change={stack => patch({stack})}/>
            <Field label={pt ? 'Integrações' : 'Integrations'} value={item.integrations??''} fromKnowledge={!!source?.integrations} change={integrations => patch({integrations})}/>
          </>;
        }}
      </Rows>
    </Section>
    <Section title={pt ? 'Tecnologias' : 'Tech stack'} icon={CodeXml} onOpen={() => jump('qualifications')} count={d.groups.reduce((n,g) => n+g.items.length,0)}>
      <div data-sort="skill">
        <Rows items={d.groups} noun="category" name={g => g.label} empty={{label:'', items:[]}} update={groups => change({groups})}>
          {(_, __, index) => <Skills groups={d.groups} index={index} knowledgeSkills={knowledgeSkills} update={groups => change({groups})}/>}
        </Rows>
      </div>
    </Section>
    <Section title={pt ? 'Formação' : 'Education'} icon={GraduationCap} onOpen={() => jump('qualifications')} count={d.education.length}>
      <Rows items={d.education} noun="education" name={v => v.course} empty={{course:'',institution:'',period:''}} update={education => change({education})}>
        {(item, patch) => {
          const source = savedRow(saved.education, item.ref);
          return <>
            <Field label={pt ? 'Curso ou graduação' : 'Degree or course'} value={item.course} fromKnowledge={!!source?.course} change={course => patch({course})}/>
            <div className={s.pair}>
              <Field label={pt ? 'Instituição' : 'Institution'} value={item.institution} fromKnowledge={!!source?.institution} change={institution => patch({institution})}/>
              <Field label={pt ? 'Período' : 'Dates'} value={item.period} fromKnowledge={!!source?.period} change={period => patch({period})}/>
            </div>
          </>;
        }}
      </Rows>
      {field('languages',pt ? 'Idiomas' : 'Languages',2)}{field('grade',pt ? 'Média' : 'Grade')}
    </Section>
    <Section title={pt ? 'Projetos' : 'Projects'} icon={FolderOpen} onOpen={() => jump('experience')} count={d.projects.length}>
      <Rows items={d.projects} noun="project" name={v => v.name} empty={{name:'',description:'',url:'',details:'',stack:''}} update={projects => change({projects})}>
        {(item, patch) => {
          const source = savedRow(saved.projects, item.ref);
          return <>
            <div className={s.pair}>
              <Field label={pt ? 'Projeto' : 'Project'} value={item.name} fromKnowledge={!!source?.name} change={name => patch({name})}/>
              <Field label="Link" value={item.url} fromKnowledge={!!source?.url} change={url => patch({url})}/>
            </div>
            <Field label={pt ? 'Descrição' : 'Description'} rows={2} value={item.description} fromKnowledge={!!source?.description} change={description => patch({description})}/>
            <Highlights text={item.details} fromKnowledge={!!source?.details} change={details => patch({details})}/>
            {item.metric && <div className={s.field}>
              <span className={s.fieldLabel}>{pt ? 'Métrica' : 'Metric'}<KnowledgeBadge/></span><span>{item.metric}</span>
            </div>}
            <Field label={pt ? 'Tecnologias' : 'Stack'} value={item.stack} fromKnowledge={!!source?.stack} change={stack => patch({stack})}/>
          </>;
        }}
      </Rows>
    </Section>
  </div></Language.Provider>;
}
