import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Printer, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import type { applicationContext } from './profile';
import type { Draft, Locale } from './draft';
import type {cvProfiles} from './knowledge';
import Editor from './editor';
import Document from './document';
import { printDocument, type CvPrintWindow } from './print-frame';
import s from './cv.module.css';

type Props = {
  snapshot: ReturnType<typeof cvProfiles>;
  context: ReturnType<typeof applicationContext>;
};

type Versions = {stack: Draft[]; index: number};

export default function Preview({ snapshot, context }: Props) {
  const {profile}=snapshot;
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
  const printFrame = useRef<HTMLIFrameElement>(null);
  const [printDraft, setPrintDraft] = useState<Draft>();
  const [printError, setPrintError] = useState(false);
  const {index, stack} = histories[locale];
  const draft = stack[index];
  const changed = JSON.stringify(draft)!==JSON.stringify(profile[locale]);
  const dirty = (['pt','en'] as const).some(code=>JSON.stringify(histories[code].stack[histories[code].index])!==JSON.stringify(profile[code]));

  async function printDraftOnLoad() {
    const frame = printFrame.current;
    const target = frame?.contentWindow as CvPrintWindow | null;
    if (!printDraft || !target) return;
    try {
      if (!target.CvPrint || !await target.CvPrint.mount({ draft: printDraft, locale: printDraft.locale === 'pt' ? 'pt-BR' : 'en' })) {
        throw new Error('CV print document unavailable');
      }
      const portrait = target.document.querySelector<HTMLImageElement>('[data-page="1"] header img');
      await portrait?.decode().catch(() => {});
      if (printFrame.current === frame) target.print();
    } catch {
      if (printFrame.current === frame) setPrintError(true);
    } finally {
      if (printFrame.current === frame) setPrintDraft(undefined);
    }
  }

  function setVersions(next: Versions | ((previous: Versions) => Versions)) {
    setHistories(previous => ({
      ...previous, [locale]: typeof next === 'function' ? next(previous[locale]) : next,
    }));
  }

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
    <div className={s.toolbar} lang={locale}>
      {changed && <span className={s.status}>{pt ? 'Rascunho editado' : 'Draft edited'}</span>}
      {stack.length > 1 && <div className={s.tools}>
        <button title={pt ? 'Desfazer' : 'Undo'} aria-label={pt ? 'Desfazer' : 'Undo'} disabled={!index} onClick={() => setVersions({stack, index: index-1})}><Undo2 size={15}/></button>
        <button title={pt ? 'Refazer' : 'Redo'} aria-label={pt ? 'Refazer' : 'Redo'} disabled={index >= stack.length-1} onClick={() => setVersions({stack, index: index+1})}><Redo2 size={15}/></button>
        <button title={pt ? 'Restaurar original' : 'Reset draft'} aria-label={pt ? 'Restaurar' : 'Reset'} onClick={() => {
          if (!changed || window.confirm(pt ? 'Descartar as alterações em português?' : 'Discard edits to the English draft?')) {
            setVersions({stack:[profile[locale]], index:0});
          }
        }}><RotateCcw size={14}/><span>{pt ? 'Restaurar' : 'Reset'}</span></button>
      </div>}
      <div className={s.languages} role="group" aria-label={pt ? 'Idioma do CV' : 'CV language'}>
        {(['pt', 'en'] as const).map(code => <button key={code} lang={code} aria-pressed={locale === code}
          data-changed={JSON.stringify(histories[code].stack[histories[code].index])!==JSON.stringify(profile[code])}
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
        <div>
          <strong>{pt ? 'Rascunho do CV' : 'CV draft'}</strong>
          <p id="cv-knowledge-source">{pt
            ? 'Os valores marcados vêm do Knowledge. Os ajustes aqui valem para este rascunho e o PDF.'
            : 'Marked values start from Knowledge. Edits here apply to this draft and its PDF.'}</p>
        </div>
        <a href="/knowledge">{pt ? 'Editar Knowledge' : 'Edit Knowledge'} ↗</a>
        <button className={s.saveButton} disabled={!!printDraft} onClick={() => {
          setPrintError(false);
          setPrintDraft(draft);
        }}><Printer size={14}/>{printDraft
          ? (pt ? 'Preparando…' : 'Preparing…')
          : (pt ? 'Imprimir / Salvar PDF' : 'Print / Save PDF')}</button>
        {printError && <span role="alert">{pt ? 'Não foi possível preparar o PDF.' : 'Could not prepare the PDF.'}</span>}
      </div>
      <Editor draft={draft} saved={profile[locale]} change={change} jump={section => jump(`[data-cv-section="${section}"]`)}/>
    </aside>
    <Document draft={draft} zoom={zoom}/>
    {printDraft && <iframe className={s.printFrame} ref={printFrame} title="CV PDF" tabIndex={-1}
      aria-hidden="true" srcDoc={printDocument} onLoad={() => void printDraftOnLoad()}/>}
  </div>;
}

