import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import type { Draft } from './draft';
import s from './cv.module.css';

function Section({title, count, children, open}: {
  title: string; count?: number; children: React.ReactNode; open?: boolean;
}) {
  return <details open={open} className={s.section}>
    <summary><ChevronDown size={14}/>{title}<small>{count}</small></summary>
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

function Rows<T>({items, noun, empty, update, children}: {
  items: T[]; noun: string; empty: T; update: (items: T[]) => void;
  children: (item: T, patch: (change: Partial<T>) => void) => React.ReactNode;
}) {
  function move(i: number, delta: number) {
    const copy = [...items];
    copy.splice(i + delta, 0, ...copy.splice(i, 1));
    update(copy);
  }
  return <>
    {items.map((item, i) => <div className={s.row} key={i}>
      <div>{children(item, patch => update(items.map((v, j) => i === j ? {...v, ...patch} : v)))}</div>
      <div className={s.controls}>
        <button aria-label={`Move ${noun} ${i+1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={13}/></button>
        <button aria-label={`Move ${noun} ${i+1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13}/></button>
        <button aria-label={`Remove ${noun} ${i+1}`} onClick={() => update(items.filter((_, j) => i !== j))}><Trash2 size={13}/></button>
      </div>
    </div>)}
    <button className={s.add} onClick={() => update([...items, empty])}><Plus size={14}/> Add {noun}</button>
  </>;
}

function Skills({group, patch}: {
  group: Draft['groups'][number]; patch: (v: Partial<Draft['groups'][number]>) => void;
}) {
  const { items, label } = group;
  const [pending, setPending] = useState('');
  function append() {
    const values = pending.split(',').map(value => value.trim()).filter(Boolean);
    if (values.length) patch({ items: [...new Set([...items, ...values])] });
    setPending('');
  }
  return <>
    <input className={s.category} aria-label="Skill category" value={label} onChange={e => patch({ label: e.target.value })}/>
    <div className={s.chips}>
      {items.map((item, i) => <span key={i}>
        <input value={item} aria-label={`${label} skill ${i+1}`} size={Math.max(item.length, 2)}
          onChange={e => patch({items: items.map((v, j) => i === j ? e.target.value : v)})}/>
        <button aria-label={`Remove ${item}`} onClick={() => patch({items: items.filter((_, j) => j !== i)})}><X size={12}/></button>
      </span>)}
      <span className={s.newSkill}>
        <input aria-label={`New ${label} skill`} placeholder="Add skill" value={pending} size={9}
          onChange={e => setPending(e.target.value)}
          onKeyDown={e => {
            if (!e.nativeEvent.isComposing && ['Enter', ','].includes(e.key)) {
              e.preventDefault();
              append();
            }
          }}/>
        <button aria-label={`Add skill to ${label}`} onClick={append}><Plus size={14}/></button>
      </span>
    </div>
  </>;
}

export default function Editor({draft: d, change}: {draft: Draft; change: (patch: Partial<Draft>) => void}) {
  const [photoError, setPhotoError] = useState('');
  function field(key: 'name'|'headline'|'phone'|'email'|'portfolio'|'linkedin'|'github'|'summary'|'emphasis'|'languages'|'grade'|'footer', label: string, rows?: number) {
    return <Field label={label} rows={rows} value={d[key]} change={value => change({[key]: value})}/>;
  }
  return <div className={s.form} autoCorrect="off">
    <Section title="Profile" open>
      <div className={s.pair}>{field('name', 'Name')}
        <div className={s.photoTools}>
          <label className={s.choose}>Photo<input type="file" accept="image/jpeg,image/png,image/webp"
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (file.size > 5_000_000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                setPhotoError('Choose a JPG, PNG or WebP under 5 MB.'); return;
              }
              const reader = new FileReader();
              reader.onload = () => { setPhotoError(''); change({photo: String(reader.result)}); };
              reader.onerror = () => setPhotoError('Cannot read this photo.');
              reader.readAsDataURL(file);
            }}/></label>
          {d.photo && <button aria-label="Remove photo" onClick={() => change({photo: ''})}><X size={14}/></button>}
          <label><input type="checkbox" checked={d.flag} onChange={e => change({flag: e.target.checked})}/> BR flag</label>
        </div>
      </div>
      {photoError && <span role="alert">{photoError}</span>}
      {field('headline', 'Headline')}
      <div className={s.pair}>{field('phone','Phone')}{field('email','Email')}</div>
      <div className={s.pair}>{field('portfolio','Portfolio')}{field('linkedin','LinkedIn')}</div>
      <div className={s.pair}>{field('github','GitHub')}{field('footer','Footer label')}</div>
      {field('summary','Summary',4)}
      {field('emphasis','Bold closing line')}
    </Section>
    <Section title="Tech stack" open count={d.groups.reduce((n,g) => n+g.items.length,0)}>
      <Rows items={d.groups} noun="category" empty={{label:'', items:[]}} update={groups => change({groups})}>
        {(group, patch) => <Skills group={group} patch={patch}/>}
      </Rows>
    </Section>
    <Section title="Education" count={d.education.length}>
      <Rows items={d.education} noun="education" empty={{course:'',institution:'',period:''}} update={education => change({education})}>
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
    <Section title="Experience" count={d.experience.length}>
      <Rows items={d.experience} noun="job" empty={{role:'',employer:'',period:'',details:''}} update={experience => change({experience})}>
        {(item, patch) => <>
          <Field label="Role" value={item.role} change={role => patch({role})}/>
          <div className={s.pair}>
            <Field label="Employer" value={item.employer} change={employer => patch({employer})}/>
            <Field label="Dates" value={item.period} change={period => patch({period})}/>
          </div>
          <Field label="Highlights · one per line" rows={5} value={item.details} change={details => patch({details})}/>
        </>}
      </Rows>
    </Section>
    <Section title="Projects" count={d.projects.length}>
      <Rows items={d.projects} noun="project" empty={{name:'',description:'',url:'',details:'',stack:''}} update={projects => change({projects})}>
        {(item, patch) => <>
          <div className={s.pair}>
            <Field label="Project" value={item.name} change={name => patch({name})}/>
            <Field label="Link" value={item.url} change={url => patch({url})}/>
          </div>
          <Field label="Description" rows={2} value={item.description} change={description => patch({description})}/>
          <Field label="Highlights · one per line" rows={3} value={item.details} change={details => patch({details})}/>
          <Field label="Stack" value={item.stack} change={stack => patch({stack})}/>
        </>}
      </Rows>
    </Section>
  </div>;
}
