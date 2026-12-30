import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Redo2, RotateCcw, Undo2 } from 'lucide-react';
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
  const [versions, setVersions] = useState({stack: [profile], index: 0});
  const [showPages, setShowPages] = useState(false);
  const [page, setPage] = useState({number: 1, total: 2});
  const layout = useRef<HTMLDivElement>(null);
  const {index, stack} = versions;
  const draft = stack[index];
  const dirty = draft !== profile;

  function change(patch: Partial<Draft>) {
    setVersions(({stack, index}) => {
      const previous = stack.slice(Math.max(0, index - 39), index + 1);
      return {stack: [...previous, {...stack[index], ...patch}], index: previous.length};
    });
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const viewer = layout.current!.querySelector<HTMLElement>('[aria-label="CV pages"]')!;
    function sync() {
      if (!viewer.clientHeight) return;
      const sheets = [...viewer.querySelectorAll<HTMLElement>('[data-page]')];
      const top = viewer.getBoundingClientRect().top;
      const visible = sheets.map(node => {
        const box = node.getBoundingClientRect();
        return Math.min(box.bottom, top + viewer.clientHeight) - Math.max(box.top, top);
      });
      const number = visible.indexOf(Math.max(...visible)) + 1;
      setPage(p => p.number === number && p.total === sheets.length ? p : {number, total: sheets.length});
    }
    const observer = new ResizeObserver(sync);
    observer.observe(viewer);
    const first = viewer.querySelector('[data-page]');
    if (first) observer.observe(first);
    const pages = new MutationObserver(sync);
    pages.observe(viewer, {childList: true});
    sync();
    viewer.addEventListener('scroll', sync);
    return () => { observer.disconnect(); pages.disconnect(); viewer.removeEventListener('scroll', sync); };
  }, []);

  function jump(selector: string) {
    const sheet = layout.current?.querySelector<HTMLElement>(selector);
    if (!sheet?.offsetWidth) return;
    const viewer = sheet.parentElement!;
    viewer.scrollTop += sheet.getBoundingClientRect().top - viewer.getBoundingClientRect().top - 18;
  }

  return <div className={s.layout} data-preview={showPages} ref={layout}>
    <div className={s.toolbar}>
      <span className={s.status} data-dirty={dirty}>{dirty ? 'Unsaved draft' : 'Candidate Knowledge'}</span>
      <div className={s.tools}>
        <button title="Undo" aria-label="Undo" disabled={!index} onClick={() => setVersions({stack, index: index-1})}><Undo2 size={15}/></button>
        <button title="Redo" aria-label="Redo" disabled={index >= stack.length-1} onClick={() => setVersions({stack, index: index+1})}><Redo2 size={15}/></button>
        <button title="Reload Candidate Knowledge" aria-label="Reset" onClick={() => {
          if (!dirty || window.confirm('Discard this draft and reload Candidate Knowledge?')) refresh();
        }}><RotateCcw size={14}/><span>Reset</span></button>
      </div>
      <button className={s.switch} onClick={() => setShowPages(!showPages)}>{showPages ? 'Edit' : 'Preview'}</button>
      <div className={s.pages}>
        <button aria-label="Previous page" disabled={page.number <= 1} onClick={() => jump(`[data-page="${page.number-1}"]`)}><ChevronLeft size={15}/></button>
        <span>{page.number} / {page.total}</span>
        <button aria-label="Next page" disabled={page.number >= page.total} onClick={() => jump(`[data-page="${page.number+1}"]`)}><ChevronRight size={15}/></button>
      </div>
      <div className={s.zoom}>
        <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => setZoom(zoom-10)}><Minus size={14}/></button>
        <button aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label="Zoom in" disabled={zoom >= 160} onClick={() => setZoom(zoom+10)}><Plus size={14}/></button>
      </div>
    </div>
    <aside aria-label="Edit CV">
      {(context.invalid || context.id) && <div className={s.note}>
        {context.invalid ? 'Invalid application ID.' : 'Application tailoring is disabled.'} Showing the general profile.
      </div>}
      <Editor draft={draft} change={change} jump={history => jump(`[data-history="${history}"]`)}/>
    </aside>
    <Document draft={draft} zoom={zoom}/>
  </div>;
}
