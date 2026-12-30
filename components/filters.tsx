import {useEffect,useRef,useState} from 'react';
import {Check, ListFilter, RotateCcw, Search, Star, X} from 'lucide-react';

type Props = {
  query:string; stars:string; archive:boolean; trash:boolean;
  setQuery:(q:string)=>void; setStars:(s:string)=>void; setArchive:(v:boolean)=>void;
};

export default function Filters({query,stars,archive,trash,setQuery,setStars,setArchive}:Props){
  const [open,setOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const count=Number(Boolean(query.trim()))+Number(stars!=='')+Number(archive&&!trash);
  function finish(){
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(()=>{
    if(!open)return;
    input.current?.focus({preventScroll:true});
    const outside=(event:PointerEvent)=>{
      if(!root.current?.contains(event.target as Node))setOpen(false);
    };
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  return <div className="filters" ref={root}
    onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}
    onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();finish();}}}>
    <button ref={trigger} className="filter-trigger" aria-label={count?'Filters, '+count+' active':'Filters'}
      title="Filters" aria-expanded={open} aria-controls="job-filters" onClick={()=>setOpen(!open)}>
      <ListFilter size={18}/>{count>0&&<span>{count}</span>}
    </button>
    <section id="job-filters" className="filter-panel" aria-label="Job filters" inert={!open}>
      <div className="filter-title"><h2>Filters</h2><button className="plain" aria-label="Close filters" onClick={finish}><X size={17}/></button></div>
      <label className="search"><Search size={16}/>
        <input ref={input} type="search" aria-label="Search jobs" placeholder="Search company, role or portal" value={query}
          onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')finish();}}/>
      </label>
      {!trash&&<fieldset><legend>Status</legend><div className="segments">
        {['Active','Archive'].map((label,i)=><button key={label} aria-pressed={archive===Boolean(i)}
          onClick={()=>setArchive(Boolean(i))}>{label}</button>)}
      </div></fieldset>}
      <fieldset><legend>Importance</legend><div className="ratings">
        {['','null','5','4','3','2','1','0'].map(value=>
          <button key={value} aria-pressed={stars===value} onClick={()=>setStars(stars===value?'':value)}>
            {value===''?'All ratings':value==='null'?'Unrated':<><Star size={14} fill={value==='0'?'none':'currentColor'}/>{value}{value==='5'?' · Review':''}</>}
          </button>)}
      </div></fieldset>
      <footer><button className="plain" disabled={!count} onClick={()=>{setStars('');setArchive(false);setQuery('');}}><RotateCcw size={14}/>Reset</button>
        <button className="primary" onClick={finish}><Check size={15}/>Done</button>
      </footer>
    </section>
  </div>;
}
