import { useEffect, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { applicationContext } from './profile';
import type { Draft } from './draft';
import Editor from './editor';
import Document from './document';
import s from './cv.module.css';

type Props = {
  profile: Draft;
  context: ReturnType<typeof applicationContext>;
  refresh: () => void;
};

export default function Preview({ profile, context, refresh }: Props) {
  const [zoom, setZoom] = useState(100);
  const [draft, setDraft] = useState(profile);
  const [showPages, setShowPages] = useState(false);
  const dirty = draft !== profile;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return <div className={s.layout} data-preview={showPages}>
    <div className={s.toolbar}>
      <span>{dirty ? 'Unsaved draft' : 'Candidate Knowledge'}</span>
      <button title="Reload Candidate Knowledge" onClick={() => {
        if (!dirty || window.confirm('Discard this draft and reload Candidate Knowledge?')) refresh();
      }}><RotateCcw size={14}/>Reset</button>
      <button className={s.switch} onClick={() => setShowPages(!showPages)}>{showPages ? 'Edit' : 'Preview'}</button>
      <div className={s.zoom}>
        <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => setZoom(zoom-10)}><Minus size={14}/></button>
        <button aria-label="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label="Zoom in" disabled={zoom >= 160} onClick={() => setZoom(zoom+10)}><Plus size={14}/></button>
      </div>
    </div>
    <aside aria-label="Edit CV">
      {(context.invalid || context.id) && <div className={s.note}>
        {context.invalid ? 'Invalid application ID.' : 'Application tailoring is disabled.'} Showing the general profile.
      </div>}
      <Editor draft={draft} change={patch => setDraft(previous => ({...previous, ...patch}))}/>
    </aside>
    <Document draft={draft} zoom={zoom}/>
  </div>;
}
