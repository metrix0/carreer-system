import { useRef, useState, type ReactNode } from 'react';
import {
  BriefcaseBusiness, Camera, ChevronDown, CodeXml, FolderOpen, GraduationCap,
  Plus, Trash2, UserRound, X, type LucideIcon,
} from 'lucide-react';
import type { Draft } from './draft';
import { Handle } from './handle';
import { moveSkill, reorder } from './order';
import s from './cv.module.css';

function Section({title, icon: Icon, count, children, open, onOpen}: {
  title: string; icon: LucideIcon; count?: number; children: ReactNode; open?: boolean; onOpen: () => void;
}) {
  return <details open={open} className={s.section}>
    <summary onClick={e => {
      if (!e.currentTarget.parentElement?.hasAttribute('open')) onOpen();
    }}><Icon size={16}/>{title}{count !== undefined && <small>{count}</small>}<ChevronDown size={15}/></summary>
    <div className={s.fields}>{children}</div>
  </details>;
}

function Field({label, value, change, rows}: {
  label: string; value: string; change: (value: string) => void; rows?: number;
}) {
  return <label className={s.field}>{label}
    {rows ? <textarea rows={rows} value={value} onChange={e => change(e.target.value)}/> :
      <input value={value} onChange={e => change(e.target.value)}/>}
  </label>;
}

function Rows<T>({items, noun, empty, update, children, name}: {
  items: T[]; noun: string; empty: T; update: (items: T[]) => void; name: (item: T) => string;
  children: (item: T, patch: (change: Partial<T>) => void, index: number) => ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  return <div data-sort={noun} ref={container} className={s.list}>
    {items.map((item, i) => <div className={s.row} key={i} data-item={noun} data-index={i}>
      <Handle label={name(item) || noun} index={i} size={items.length} move={to => update(reorder(items,i,to))}/>
      <div className={s.body}>{children(item, patch => update(items.map((v, j) => i === j ? {...v, ...patch} : v)), i)}</div>
      <button type="button" className={s.remove} title={`Remove ${noun}`} aria-label={`Remove ${noun} ${i+1}`}
        onClick={() => update(items.filter((_, j) => j !== i))}><Trash2 size={14}/></button>
    </div>)}
    <button className={s.add} onClick={() => {
      update([...items, empty]);
      requestAnimationFrame(() => container.current?.children[items.length]?.querySelector('input')?.focus());
    }}><Plus size={14}/> Add {noun}</button>
  </div>;
}

function Skills({groups, index, update}: {
  groups: Draft['groups']; index: number; update: (items: Draft['groups']) => void;
}) {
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
    <input className={s.category} aria-label="Skill category" placeholder="Category name" value={label}
      onChange={e => patch({ label: e.target.value })}/>
    <div className={s.chips}>
      {items.map((item, i) => <span key={i} data-item="skill" data-index={i} data-group={index}>
        <Handle label={item || 'skill'} index={i} size={items.length} group={index}
          move={(to, group) => update(moveSkill(groups, index, i, group, to))}/>
        <input value={item} aria-label={`${label} skill ${i+1}`} size={Math.max(item.length, 2)}
          onChange={e => patch({items: items.map((v, j) => i === j ? e.target.value : v)})}/>
        <button className={s.remove} aria-label={`Remove ${item}`} onClick={() => patch({items: items.filter((_, j) => j !== i)})}><X size={12}/></button>
      </span>)}
      <span className={s.newSkill} data-item="skill" data-index={items.length} data-group={index} data-end="">
        <input ref={input} aria-label={`New ${label} skill`} placeholder="Add skill" size={8} onBlur={append}
          onKeyDown={e => {
            if (!e.nativeEvent.isComposing && ['Enter', ','].includes(e.key)) {
              e.preventDefault();
              append();
            }
          }}/>
        <button aria-label={`Add skill to ${label}`} onMouseDown={e => e.preventDefault()}
          onClick={() => { append(); input.current?.focus(); }}><Plus size={14}/></button>
      </span>
    </div>
  </>;
}

function Highlights({text, change}: {text: string; change: (text: string) => void}) {
  const lines = text.split('\n');
  const list = useRef<HTMLDivElement>(null);
  function insert(i: number) {
    const copy = [...lines];
    copy.splice(i, 0, '');
    change(copy.join('\n'));
    requestAnimationFrame(() => list.current?.querySelectorAll('textarea')[i]?.focus());
  }
  return <div className={s.highlights} data-sort="highlight" ref={list}>
    <div>Highlights</div>
    {lines.map((line,i) => <div key={i} data-item="highlight" data-index={i} className={s.line}>
      <Handle label={`highlight ${i+1}`} index={i} size={lines.length}
        move={to => change(reorder(lines,i,to).join('\n'))}/>
      <textarea rows={1} aria-label={`Highlight ${i+1}`} placeholder="Add an achievement" value={line}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            insert(i+1);
          }
        }} onChange={e => change(lines.map((v,j) => i === j ? e.target.value : v).join('\n'))}/>
      <button className={s.remove} aria-label={`Remove highlight ${i+1}`} disabled={!text}
        onClick={() => change(lines.filter((_,j) => j !== i).join('\n'))}><X size={14}/></button>
    </div>)}
    <button className={s.add} onClick={() => insert(lines.length)}><Plus size={13}/> Add highlight</button>
  </div>;
}

function Portrait({draft: d, change}: {draft: Draft; change: (patch: Partial<Draft>) => void}) {
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  return <>
    <div className={s.photoTools}>
      {d.photo && d.photo !== failed
        ? <img src={d.photo} referrerPolicy="no-referrer" alt="" onError={() => setFailed(d.photo)}/>
        : <UserRound size={24}/>}
      <label className={s.choose}><Camera size={14}/>{d.photo ? 'Change photo' : 'Add photo'}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 5_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
            setError('Choose a JPG, PNG or WebP under 5 MB.'); return;
          }
          const reader = new FileReader();
          reader.onload = () => { setError(''); change({photo: String(reader.result)}); };
          reader.onerror = () => setError('Cannot read this photo.');
          reader.readAsDataURL(file);
        }}/>
      </label>
      {d.photo && <button className={s.remove} aria-label="Remove photo" onClick={() => change({photo: ''})}><Trash2 size={14}/></button>}
      <label><input type="checkbox" checked={d.flag} onChange={e => change({flag: e.target.checked})}/> Brazil flag</label>
    </div>
    {error && <span role="alert">{error}</span>}
  </>;
}

type Props = {draft: Draft; change: (patch: Partial<Draft>) => void; jump: (history: boolean) => void};

export default function Editor({draft: d, change, jump}: Props) {
  function field(key: 'name'|'headline'|'phone'|'email'|'portfolio'|'linkedin'|'github'|'summary'|'emphasis'|'languages'|'grade'|'footer', label: string, rows?: number) {
    return <Field label={label} rows={rows} value={d[key]} change={value => change({[key]: value})}/>;
  }
  return <div autoCorrect="off">
    <Section title="Profile" icon={UserRound} open onOpen={() => jump(false)}>
      <Portrait draft={d} change={change}/>
      {field('name','Name')}
      {field('headline','Headline')}
      <div className={s.pair}>{field('phone','Phone')}{field('email','Email')}</div>
      <div className={s.pair}>{field('portfolio','Portfolio')}{field('linkedin','LinkedIn')}</div>
      <div className={s.pair}>{field('github','GitHub')}{field('footer','Footer label')}</div>
      {field('summary','Summary',4)}
      {field('emphasis','Bold closing line')}
    </Section>
    <Section title="Tech stack" icon={CodeXml} open onOpen={() => jump(false)} count={d.groups.reduce((n,g) => n+g.items.length,0)}>
      <div data-sort="skill">
        <Rows items={d.groups} noun="category" name={g => g.label} empty={{label:'', items:[]}} update={groups => change({groups})}>
          {(_, __, index) => <Skills groups={d.groups} index={index} update={groups => change({groups})}/>}
        </Rows>
      </div>
    </Section>
    <Section title="Education" icon={GraduationCap} onOpen={() => jump(false)} count={d.education.length}>
      <Rows items={d.education} noun="education" name={v => v.course} empty={{course:'',institution:'',period:''}} update={education => change({education})}>
        {(item, patch) => <>
          <Field label="Degree or course" value={item.course} change={course => patch({course})}/>
          <div className={s.pair}>
            <Field label="Institution" value={item.institution} change={institution => patch({institution})}/>
            <Field label="Dates" value={item.period} change={period => patch({period})}/>
          </div>
        </>}
      </Rows>
      {field('languages','Languages',2)}{field('grade','Grade')}
    </Section>
    <Section title="Experience" icon={BriefcaseBusiness} onOpen={() => jump(true)} count={d.experience.length}>
      <Rows items={d.experience} noun="job" name={v => v.role} empty={{role:'',employer:'',period:'',details:''}} update={experience => change({experience})}>
        {(item, patch) => <>
          <Field label="Role" value={item.role} change={role => patch({role})}/>
          <div className={s.pair}>
            <Field label="Employer" value={item.employer} change={employer => patch({employer})}/>
            <Field label="Dates" value={item.period} change={period => patch({period})}/>
          </div>
          <Highlights text={item.details} change={details => patch({details})}/>
        </>}
      </Rows>
    </Section>
    <Section title="Projects" icon={FolderOpen} onOpen={() => jump(true)} count={d.projects.length}>
      <Rows items={d.projects} noun="project" name={v => v.name} empty={{name:'',description:'',url:'',details:'',stack:''}} update={projects => change({projects})}>
        {(item, patch) => <>
          <div className={s.pair}>
            <Field label="Project" value={item.name} change={name => patch({name})}/>
            <Field label="Link" value={item.url} change={url => patch({url})}/>
          </div>
          <Field label="Description" rows={2} value={item.description} change={description => patch({description})}/>
          <Highlights text={item.details} change={details => patch({details})}/>
          <Field label="Stack" value={item.stack} change={stack => patch({stack})}/>
        </>}
      </Rows>
    </Section>
  </div>;
}
