import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import type { applicationContext } from './profile';
import type { Draft, Locale } from './draft';
import {sameCvContent,type cvProfiles} from './knowledge';
import Editor from './editor';
import Document from './document';
import s from './cv.module.css';

type Props = {
  snapshot: ReturnType<typeof cvProfiles>;
  save: (drafts:Record<Locale,Draft>)=>Promise<Record<Locale,Draft>>;
  context: ReturnType<typeof applicationContext>;
};

type Versions = {stack: Draft[]; index: number};

export default function Preview({ snapshot, context, save }: Props) {
  const {profile,base}=snapshot;
  const [saving,setSaving]=useState(false),[saved,setSaved]=useState(''),[saveError,setSaveError]=useState('');
  const [zoom, setZoom] = useState(100);
  const [locale, setLocale] = useState<Locale>('en');
  const pt = locale === 'pt';
  const [histories, setHistories] = useState(() => ({
    en: {stack: [profile.en], index: 0},
    pt: {stack: [profile.pt], index: 0},
  }));
  const [showPages, setShowPages] = useState(false);
  const [page, setPage] = useState({number: 1, total: 2});
  const layout = useRef<HTMLDivElement>(null);
  const {index, stack} = histories[locale];
  const draft = stack[index];
  const changed = JSON.stringify(draft)!==JSON.stringify(profile[locale]);
  const dirty = (['pt','en'] as const).some(code=>JSON.stringify(histories[code].stack[histories[code].index])!==JSON.stringify(profile[code]));

  const current={en:histories.en.stack[histories.en.index],pt:histories.pt.stack[histories.pt.index]};
  const contentDirty=!sameCvContent(current.en,profile.en)||!sameCvContent(current.pt,profile.pt);
  async function saveContent(){
    if(saving||!contentDirty)return;
    setSaving(true);setSaved('');setSaveError('');
    try{
      const updated=await save(current);
      // Preserve local-only presentation settings while clearing the saved content's undo stack.
      const next=(code:Locale)=>({...updated[code],photo:current[code].photo,flag:current[code].flag,footer:current[code].footer});
      setHistories({en:{stack:[next('en')],index:0},pt:{stack:[next('pt')],index:0}});
      setSaved('saved');
    }catch(error){setSaveError(error instanceof Error&&error.message==='conflict'?'conflict':'save');}
    finally{setSaving(false);}
  }
  function setVersions(next: Versions | ((previous: Versions) => Versions)) {
    setHistories(previous => ({
      ...previous, [locale]: typeof next === 'function' ? next(previous[locale]) : next,
    }));
  }

  function change(patch: Partial<Draft>) {
    if(saving)return;
    setSaved('');setSaveError('');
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
    <div className={s.toolbar} lang={locale}>
      {changed && <span className={s.status}>{pt ? 'Não salvo' : 'Unsaved'}</span>}
      {stack.length > 1 && <div className={s.tools}>
        <button title={pt ? 'Desfazer' : 'Undo'} aria-label={pt ? 'Desfazer' : 'Undo'} disabled={saving||!index} onClick={() => setVersions({stack, index: index-1})}><Undo2 size={15}/></button>
        <button title={pt ? 'Refazer' : 'Redo'} aria-label={pt ? 'Refazer' : 'Redo'} disabled={saving||index >= stack.length-1} onClick={() => setVersions({stack, index: index+1})}><Redo2 size={15}/></button>
        <button disabled={saving} title={pt ? 'Restaurar original' : 'Reset draft'} aria-label={pt ? 'Restaurar' : 'Reset'} onClick={() => {
          if (!changed || window.confirm(pt ? 'Descartar as alterações em português?' : 'Discard edits to the English draft?')) {
            setVersions({stack:[profile[locale]], index:0});
          }
        }}><RotateCcw size={14}/><span>{pt ? 'Restaurar' : 'Reset'}</span></button>
      </div>}
      <div className={s.languages} role="group" aria-label={pt ? 'Idioma do CV' : 'CV language'}>
        {(['pt', 'en'] as const).map(code => <button key={code} lang={code} aria-pressed={locale === code}
          data-changed={!sameCvContent(histories[code].stack[histories[code].index],profile[code])}
          title={code === 'pt' ? 'Português' : 'English'} onClick={() => setLocale(code)}>
          {code.toUpperCase()}
        </button>)}
      </div>
      <button className={s.switch} onClick={() => setShowPages(!showPages)}>
        {showPages ? (pt ? 'Editar' : 'Edit') : (pt ? 'Prévia' : 'Preview')}
      </button>
      <div className={s.pages}>
        <button aria-label={pt ? 'Página anterior' : 'Previous page'} disabled={page.number <= 1} onClick={() => jump(`[data-page="${page.number-1}"]`)}><ChevronLeft size={15}/></button>
        <span>{page.number} / {page.total}</span>
        <button aria-label={pt ? 'Próxima página' : 'Next page'} disabled={page.number >= page.total} onClick={() => jump(`[data-page="${page.number+1}"]`)}><ChevronRight size={15}/></button>
      </div>
      <div className={s.zoom}>
        <button aria-label={pt ? 'Diminuir zoom' : 'Zoom out'} disabled={zoom <= 60} onClick={() => setZoom(zoom-10)}><Minus size={14}/></button>
        <button aria-label={pt ? 'Restaurar zoom' : 'Reset zoom'} title={pt ? 'Restaurar zoom' : 'Reset zoom'} onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label={pt ? 'Aumentar zoom' : 'Zoom in'} disabled={zoom >= 160} onClick={() => setZoom(zoom+10)}><Plus size={14}/></button>
      </div>
    </div>
    <aside lang={locale} aria-label={pt ? 'Editar CV' : 'Edit CV'}>
      {(context.invalid || context.id) && <div className={s.note}>
        {pt ? (context.invalid ? 'ID de candidatura inválido.' : 'Personalização por vaga desativada.') :
          (context.invalid ? 'Invalid application ID.' : 'Application tailoring is disabled.')}
        {pt ? ' Exibindo o perfil geral.' : ' Showing the general profile.'}
      </div>}
      <div className={s.savePanel}>
        <div><strong>{pt?'Dados do CV':'CV knowledge'}</strong><p>{pt?'Alterações de conteúdo são salvas no Knowledge. A foto permanece local.':'Content edits save to Knowledge. Photo and layout edits stay local.'}</p></div>
        <button className={s.saveButton} disabled={!contentDirty||saving} onClick={()=>void saveContent()}>{saving?(pt?'Salvando…':'Saving…'):(pt?'Salvar conteúdo':'Save content')}</button>
        {!sameCvContent(draft,base[locale])&&<button disabled={saving} onClick={()=>{
          if(window.confirm(pt?'Restaurar dados do Knowledge nesta versão?':'Restore Knowledge defaults for this language?'))
            change(Object.fromEntries(Object.entries(base[locale]).filter(([key])=>!['locale','photo','flag','footer'].includes(key))));
        }}>{pt?'Usar dados do Knowledge':'Use Knowledge defaults'}</button>}
        <a href="/knowledge">{pt?'Ver Knowledge':'View Knowledge'} ↗</a>
        {saved&&<span role="status">{pt?'Salvo no Knowledge.':'Saved to Knowledge.'}</span>}
        {saveError&&<span role="alert">{saveError==='conflict'?(pt?'Dados alterados em outra aba. Copie suas alterações antes de recarregar.':'Changed elsewhere. Copy your edits before reloading.'):(pt?'Não foi possível salvar. Tente novamente.':'Could not save. Try again.')}</span>}
      </div>
      <fieldset disabled={saving} className={s.editorFieldset}><Editor draft={draft} change={change} jump={history => jump(`[data-history="${history}"]`)}/></fieldset>
    </aside>
    <Document draft={draft} zoom={zoom}/>
  </div>;
}
