'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, ChevronUp, FileText, Mail, Printer, X } from 'lucide-react';
import { draftFrom, type Draft } from '@/app/cv/draft';
import type { Job } from '@/lib/board';
import { supabase } from '@/lib/supabase';
import { approvedProfile, type ApprovedProfile } from '@/server/cv/profile';
import { customizationFields, jobFields, toParameters, type Field, type FormValues } from '@/server/cv/fields';
import { customize, jobExcerpt } from '@/server/cv/content';
import { printInput, type DocumentInput } from '@/server/cv/builder';
import s from './generate-cv.module.css';

type Details = Record<typeof jobFields[number]['key'], string>;
const blank: Details = { company: '', position: '', description: '' };
type Source = { draft: Draft; editor: unknown; revision: string; profile?: ApprovedProfile };
type Frame = Window & { CvPrint?: { mount(input: DocumentInput): Promise<boolean> } };

export default function GenerateCv({ jobs }: { jobs: Job[] }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <FileText size={16}/>Generate CV
    </button>
    {open && createPortal(<Generator jobs={jobs} close={() => setOpen(false)}/>, document.body)}
  </>;
}

function Generator({ jobs, close }: { jobs: Job[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [source, setSource] = useState<Source>();
  const [withLetter, setWithLetter] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Details>>({ '': blank });
  const [choices, setChoices] = useState<FormValues>({});
  const [message, setMessage] = useState('');
  const [custom, setCustom] = useState(false);
  const [preview, setPreview] = useState<DocumentInput>();
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [scale, setScale] = useState(0.65);
  const [pages, setPages] = useState(0);
  const [notice, setNotice] = useState('');
  const jobRequest = useRef<AbortController | null>(null);
  const details = drafts[selected] ?? blank;
  const fields: readonly Field[] = useMemo(() => source?.profile ? customizationFields(source.profile) : [], [source]);
  const available = useMemo(() => jobs.filter(j => !('in_trash' in j && j.in_trash))
    .sort((a, b) => Number(b.outcome === 'active') - Number(a.outcome === 'active') ||
      a.company.localeCompare(b.company) || a.position.localeCompare(b.position)), [jobs]);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => { jobRequest.current?.abort(); el.close(); };
  }, []);

  useEffect(() => {
    if (source && (!withLetter || source.profile)) {
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    async function load() {
      try {
        if (!source) {
          const editor = await supabase.rpc('get_cv_editor').abortSignal(signal);
          if (signal.aborted) return;
          if (editor.error) throw new Error();
          const draft = draftFrom(editor.data);
          if (!draft.name) throw new Error();
          setSource({ draft, editor: editor.data, revision: editor.data.updated_at });
        } else {
          const base = await supabase.rpc('get_cv_profile').abortSignal(signal);
          if (signal.aborted) return;
          if (base.error) throw new Error();
          const profile = approvedProfile(base.data, 'en');
          if (profile.cv.updatedAt !== source.revision) throw new Error();
          setSource({ ...source, profile });
        }
      } catch { if (!signal.aborted) setFailed(true); }
    }
    void load();
    return () => controller.abort();
  }, [source, retry, withLetter]);

  async function chooseJob(id: string) {
    jobRequest.current?.abort();
    setSelected(id);
    setError('');
    setNotice('');
    const job = jobs.find(j => j.id === id);
    if (!job || drafts[id]) return;
    const initial = { company: job.company, position: job.position, description: jobExcerpt(null, job.requirements) };
    setDrafts(prev => ({ ...prev, [id]: initial }));
    const controller = new AbortController();
    jobRequest.current = controller;
    try {
      const { data, error } = await supabase.from('applications')
        .select('description:source_data->description').eq('id', id)
        .eq('updated_at', job.updated_at).abortSignal(controller.signal).maybeSingle();
      if (controller.signal.aborted) return;
      if (error || !data) throw new Error();
      const description = jobExcerpt(data.description, job.requirements);
      // Never replace text the owner edited while the posting was loading.
      setDrafts(prev => prev[id].description !== initial.description ? prev :
        { ...prev, [id]: { ...prev[id], description } });
    } catch {
      if (!controller.signal.aborted) setNotice('The full posting was unavailable. Review the excerpt before printing.');
    }
  }

  function build() {
    if (!source) return;
    setError('');
    try {
      if (!withLetter) {
        setReady(false);
        setPreview({ draft: { ...source.draft, photo: '' }, locale: 'en' });
        return;
      }
      if (!source.profile) return;
      const selection = customize(source.profile, {
        ...details, id: selected, updated_at: '', importance: null, requirements: null,
      }, 'en', toParameters(fields, choices));
      const input = printInput(source.editor, source.profile, selection, 'en');
      if (custom) {
        const paragraphs = message.split(/\n+/).map(text => text.trim()).filter(Boolean);
        if (!paragraphs.length) { setError('Write your letter or switch to the guided options.'); return; }
        input.cover.paragraphs = paragraphs;
      }
      jobRequest.current?.abort();
      setReady(false);
      setPreview(input);
    } catch { setError('Check the job details and CV selections. If your profile changed, reopen the generator.'); }
  }

  useEffect(() => {
    if (!preview || !frame.current) return;
    const container = frame.current.parentElement!;
    const observer = new ResizeObserver(() => setScale(Math.min(1, container.clientWidth / 816)));
    observer.observe(container);
    return () => observer.disconnect();
  }, [preview]);

  async function render() {
    const target = frame.current;
    const win = target?.contentWindow as Frame | null;
    if (!preview || !win) return;
    try {
      if (!win.CvPrint) throw new Error();
      const fits = await win.CvPrint.mount(preview);
      if (frame.current !== target) return;
      if (!fits) {
        setPreview(undefined);
        setError('The cover letter exceeds one page. Shorten the letter or job excerpt.');
        return;
      }
      const count = win.document.querySelectorAll('[data-page]').length;
      if (!count) throw new Error();
      setPages(count + (preview.cover ? 1 : 0));
      setReady(true);
    } catch {
      if (frame.current !== target) return;
      setPreview(undefined);
      setError('The preview could not load. Check your connection and try again.');
    }
  }

  function controls(section: Field['section']) {
    return fields.filter(field => field.section === section && !(custom && field.key.startsWith('cover_letter.'))).map(field =>
      <Control key={field.key} field={field} value={choices[field.key]}
        change={value => setChoices(prev => ({ ...prev, [field.key]: value }))}/>);
  }

  return <dialog className={s.dialog} ref={dialog} aria-labelledby="cv-generator-title" onCancel={close}>
    <div className={s.top}>
      <div className={s.icon}><FileText size={20}/></div>
      <div><h2 id="cv-generator-title">{preview ? 'CV preview' : 'Generate CV'}</h2>
        <span>{source ? source.draft.name + ' · English' : 'English CV'}</span>
      </div>
      <button className="icon-button" aria-label="Close dialog" onClick={close}><X size={19}/></button>
    </div>
    {preview ? <>
      <div className={s.preview}>
        <div className={s.paper}>
          <div style={{ height: pages * 1056 * scale }}>
            <iframe onLoad={render} ref={frame} title={preview.cover ? 'Cover letter and CV' : 'CV'}
              style={{ height: Math.max(1, pages) * 1056, transform: 'scale(' + scale + ')' }}
              srcDoc={'<!doctype html><meta charset="utf-8"><title>CV</title><div id="root"></div><script src="/cv-print.js"></script>'}/>
          </div>
        </div>
      </div>
      <div className={s.actions}>
        <button onClick={() => setPreview(undefined)}><ArrowLeft size={15}/>Edit</button>
        <span role="status">{ready ? pages + ' pages' : 'Preparing…'}</span>
        <button className="primary" disabled={!ready} onClick={() => frame.current?.contentWindow?.print()}>
          <Printer size={15}/>Print / Save PDF
        </button>
      </div>
    </> : <form onSubmit={event => { event.preventDefault(); build(); }}>
      <div className={s.scroll}>
        <div className={s.modes} role="group" aria-label="Document">
          <button type="button" aria-pressed={!withLetter} onClick={() => { setWithLetter(false); setError(''); }}>
            <FileText size={17}/>CV only
          </button>
          <button type="button" aria-pressed={withLetter} onClick={() => { setWithLetter(true); setError(''); }}>
            <Mail size={17}/>CV + cover letter
          </button>
        </div>
        {!withLetter && source && <div className={s.saved}>
          <strong>{source.draft.name}</strong>
          {source.draft.headline && <span>{source.draft.headline}</span>}
          <p>Your saved CV, in its original order.</p>
        </div>}
        {withLetter && <>
        <label>Saved job
          <select value={selected} onChange={event => void chooseJob(event.target.value)}>
            <option value="">Enter job details manually</option>
            {available.map(job => <option value={job.id} key={job.id}>
              {job.company} · {job.position}{job.outcome === 'active' ? '' : ' (archived)'}
            </option>)}
          </select>
        </label>
        <div className={s.grid}>
          {jobFields.map(field => {
            const props = {
              required: field.required, maxLength: field.limit, value: details[field.key],
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                const text = e.target.value;
                setDrafts(prev => ({ ...prev, [selected]: { ...prev[selected], [field.key]: text } }));
              },
            };
            return <label key={field.key} className={!field.required ? s.wide : undefined}>
              <span>{field.label}{!field.required && <small>{details[field.key].length} / {field.limit}</small>}</span>
              {field.required ? <input {...props} pattern=".*\S.*"/> :
                <textarea {...props} rows={3} placeholder="Optional · shown at the bottom of the letter"/>}
            </label>;
          })}
        </div>
        {notice && <p role="status">{notice}</p>}
        </>}
        {failed ? <div role="alert">Couldn’t load your CV. <button type="button" onClick={() => { setSource(undefined); setRetry(retry + 1); }}>Retry</button></div>
          : !source || (withLetter && !source.profile) ? <p role="status">Loading CV…</p> : withLetter && source.profile && <>
            <div className={s.letter}>
              <h3>Cover letter</h3>
              <label className={s.toggle}><input type="checkbox" checked={custom} onChange={e => setCustom(e.target.checked)}/>Write my own letter</label>
            </div>
            <div className={s.grid}>{controls('letter')}</div>
            {custom && <label>Letter body<textarea rows={6} required value={message}
              placeholder="Write your paragraphs here. The greeting and signature are included."
              onChange={e => setMessage(e.target.value)}/></label>}
            <details className={s.order}>
              <summary>CV order</summary>
              <p>Choose what appears first. {source.profile.legacy ? 'Projects and experience keep their saved order.' : 'Fixed entries stay in place.'}</p>
              <div className={s.grid}>{controls('order')}</div>
            </details>
          </>}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className={s.actions}>
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={!source || (withLetter && !source.profile)}>Preview CV<ArrowRight size={15}/></button>
      </div>
    </form>}
  </dialog>;
}

function Control({ field, value, change }: {
  field: Field; value?: number | string[]; change: (value: number | string[]) => void;
}) {
  if (field.kind === 'variant') return <label>{field.label}
    <select value={typeof value === 'number' ? value : 0} onChange={e => change(Number(e.target.value))}>
      {field.options.map((label, index) => <option key={label} value={index}>{label}</option>)}
    </select>
  </label>;
  if (!field.options.length) return null;
  const selected = Array.isArray(value) ? value : [];
  const remaining = field.options.filter(o => !selected.includes(o.value));
  const max = field.limit ?? field.options.length;
  return <div className={s.wide}>
    <label><span>{field.label}{field.limit && <small>{selected.length} / {max}</small>}</span>
      <select value="" disabled={selected.length >= max || !remaining.length}
        onChange={e => change([...selected, e.target.value])}>
        <option value="" disabled>{selected.length >= max ? 'Selection complete' : 'Choose ' + field.label.toLowerCase() + '…'}</option>
        {remaining.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
    {selected.length > 0 && <div className={s.chips}>{selected.map((key, i) => {
      const label = field.options.find(option => option.value === key)?.label;
      return <div key={key} title={label}>
        {i > 0 && <button type="button" aria-label={'Move up ' + label} onClick={() => {
          const copy = [...selected];
          [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
          change(copy);
        }}><ChevronUp size={14}/></button>}
        <span>{label}</span>
        <button type="button" aria-label={'Remove ' + label} onClick={() => change(selected.filter(item => item !== key))}><X size={13}/></button>
      </div>;
    })}</div>}
  </div>;
}
