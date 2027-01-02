'use client';
import {useEffect,useState} from 'react';
import {ArrowLeft,BookOpen,BriefcaseBusiness,Check,ChevronRight,FileText,GraduationCap,ListChecks,LockKeyhole,MessageSquareText,Pencil,Plus,Search,SlidersHorizontal,UserRound} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {isRecord,fieldChange,knowledgeLabel,matchesSection,sectionsFor,isRetiredKnowledgeKey,type CandidateKnowledge,type Group,type KnowledgeSection} from '@/lib/knowledge';
import KnowledgeField,{hasCvUse,UsageTags} from './knowledge-value';
import {websiteUsedPaths} from '@/lib/website-knowledge.mjs';
import {cvUsedPaths} from '@/app/cv/knowledge';
import KnowledgeEditor,{FieldType,blank} from './knowledge-editor';

const categories=[
  ['gather','Job preferences',ListChecks],
  ['profile','Profile',UserRound],
  ['experience','Work & skills',BriefcaseBusiness],
  ['education','Education',GraduationCap],
  ['answers','Application answers',MessageSquareText],
  ['identity','Private identity',LockKeyhole],
  ['publication','Publication settings',SlidersHorizontal]
] as const;

export default function Knowledge(){
  const [user,setUser]=useState<string|null>();
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange((_,session)=>setUser(session?.user.id??null));
    return ()=>data.subscription.unsubscribe();
  },[]);
  return <div className="knowledge-page">
    <header><a href="/" className="nav-button"><ArrowLeft size={15}/>Dashboard</a>
      <div className="brand"><BookOpen size={20}/>Knowledge</div>
      <a href="/cv" className="nav-button"><FileText size={15}/>CV editor</a>
    </header>
    {user?<Library key={user}/>:<main className="k-status">{user===null?<a href="/">Sign in to view Knowledge</a>:'Checking session…'}</main>}
  </div>;
}

function Library(){
  const [data,setData]=useState<CandidateKnowledge>();
  const [attempt,setAttempt]=useState(0),[query,setQuery]=useState('');
  const [group,setGroup]=useState<Group>('gather'),[revealed,setRevealed]=useState(false);
  const [draft,setDraft]=useState<KnowledgeSection|null>(null);
  const [adding,setAdding]=useState(false),[type,setType]=useState('Text');
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        const result=await supabase.rpc('get_candidate_knowledge');
        if(result.error||!result.data)throw Error();
        if(active)setData(result.data);
      }catch{if(active)setError('Knowledge is unavailable. Check your account and try again.');}
    }
    void load();
    return ()=>{active=false;};
  },[attempt]);
  useEffect(()=>{
    if(!draft)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[draft]);
  function reload(){
    setDraft(null);setData(undefined);setError('');setStatus('');setRevealed(false);setAttempt(n=>n+1);
  }
  if(!data)return <main className="k-status">{error?<><p role="alert">{error}</p><button onClick={reload}>Retry</button></>:'Loading knowledge…'}</main>;
  const searching=!!query.trim();
  const locked=group==='identity'&&!revealed;
  const used=cvUsedPaths(data.knowledge);
  const website=websiteUsedPaths(data.knowledge);
  const groups=categories.map(([id,name,Icon])=>({id,name,Icon,sections:sectionsFor(data,id)}));
  const current=groups.find(g=>g.id===group)!;
  const shown=searching?groups.flatMap(g=>g.id==='publication'||g.id==='identity'&&!revealed?[]:g.sections.filter(s=>matchesSection(s,query))):locked?[]:current.sections;
  const rules=data.knowledge.search_criteria??{};
  const newRule=adding&&draft?.group==='gather'&&isRecord(rules);
  const duplicate=draft&&adding&&(Object.hasOwn(newRule?rules:draft.group==='identity'?data.identity:data.knowledge,draft.key.trim())||(!newRule&&draft.group!=='identity'&&(isRetiredKnowledgeKey(draft.key.trim())||draft.key.trim()==='cv_usage')));
  const updated=group==='identity'?data.identity_updated_at:data.updated_at;

  function edit(section:KnowledgeSection,newKey=false){
    setDraft(section);setAdding(newKey);setStatus('');setError('');setType('Text');
  }
  async function save(){
    if(!draft||!data||duplicate||busy)return;
    const change=newRule?{...draft,key:"search_criteria",value:{...rules,[draft.key.trim()]:draft.value}}:adding?{...draft,key:draft.key.trim()}:draft;
    if(!change.key||(adding&&!draft.key.trim()))return;
    setError('');setBusy(true);
    try{
      const {data:result,error}=await supabase.rpc('save_knowledge_field',fieldChange(data,change));
      if(error||!result){
        setError(error?.code==='40001'?'This field changed elsewhere. Copy your edits before reloading.':'Could not save. Check your connection and try again.');
        return;
      }
      setData(result);setDraft(null);
      setStatus((newRule?'Preference':knowledgeLabel(change.key))+' saved.');
      if(adding){
        const target=change.group==='identity'?'identity':categories.find(([id])=>id!=='identity'&&sectionsFor(result,id).some(s=>s.key===change.key))?.[0];
        setGroup(target??'profile');
      }
    }catch(err){setError(err instanceof Error?err.message:'Could not confirm the save. Reload to check the latest version.');}
    finally{setBusy(false);}
  }
  return <main className="k-layout">
    <aside>
      <div className="k-search"><Search size={16}/><input type="search" disabled={!!draft} placeholder="Search knowledge" aria-label="Search knowledge"
        value={query} onChange={e=>{setQuery(e.target.value);setStatus('');}}/></div>
      <nav aria-label="Knowledge categories">
        {groups.filter(g=>g.id!=='publication').map(({id,name,Icon,sections})=><button key={id} disabled={!!draft} aria-current={!searching&&id===group?'page':undefined}
          onClick={()=>{setGroup(id);setQuery('');setRevealed(false);setStatus('');}}>
          <Icon size={16}/>{name}{id!=='identity'&&<span>{sections.length}</span>}
        </button>)}
      </nav>
      <button className="k-publication" disabled={!!draft} aria-current={!searching&&group==='publication'?'page':undefined}
        onClick={()=>{setGroup('publication');setQuery('');setRevealed(false);setStatus('');}}><SlidersHorizontal size={15}/>Publication settings</button>
      <a className="k-rules" href="https://github.com/metrix0/carreer-system/blob/main/AGENTS.md" target="_blank" rel="noreferrer">Operating rules ↗</a>
    </aside>
    <section className="k-panel">
      <div className="k-heading">
        <div><h1>{searching?'Search results':current.name}</h1>
          {searching?<p>{shown.length} matching sections{!revealed&&' · Private identity hidden'}</p>
            :group==='gather'?<p>Roles, compensation, work location and availability.</p>
            :updated&&<p>Updated {new Date(updated).toLocaleDateString('en-GB')}</p>}
        </div>
        {!searching&&!draft&&!locked&&group!=='publication'&&(group==='gather'?
          <button className="primary" onClick={()=>isRecord(rules)?edit({group:'gather',title:'New preference',key:'',value:''},true):edit(current.sections.find(s=>s.key==='search_criteria')!)}><Plus size={15}/>Add preference</button>:
          <button className="primary" onClick={()=>edit({group:group==='identity'?'identity':'profile',key:'',title:'New entry',value:''},true)}><Plus size={15}/>Add entry</button>)}
      </div>
      {status&&<p className="k-saved" role="status"><Check size={15}/> {status}</p>}
      {draft?<form className="k-card k-edit" autoComplete="off" onSubmit={e=>{e.preventDefault();void save();}}>
        <fieldset disabled={busy}>
          <h2>{draft.title}</h2>{draft.key==='cv_usage'&&<p>Each output takes the first N items in Knowledge order. A limit of 0 hides that section.</p>}{(draft.key==='employment_history'||draft.key==='education_history')&&<p>Dates: YYYY, YYYY-MM or YYYY-MM-DD. Leave End date blank for an ongoing role or course; the display period is generated automatically.</p>}
          {adding&&<>
            <label>{newRule?"Preference name":"Entry name"}<input required pattern=".*\S.*" value={draft.key} onChange={e=>setDraft({...draft,key:e.target.value})}/></label>
            {duplicate&&<p role="alert">This name is already in use or reserved. Choose a different entry name.</p>}

            <FieldType type={type} change={t=>{setType(t);setDraft({...draft,value:blank(t)});}}/>
          </>}
          {adding&&type!=='Not provided'&&<strong>Value</strong>}
          {(!adding||type!=='Not provided')&&<KnowledgeEditor label={adding?'Value':draft.title} value={draft.value}
            fixed={draft.key==='cv_usage'||draft.group==='gather'&&draft.key==='compensation'} history={draft.key==='employment_history'||draft.key==='education_history'?draft.key:undefined}
            change={value=>setDraft({...draft,value})}/>}
          {error&&<div role="alert">{error} <button type="button" onClick={reload}>Discard and reload</button></div>}
          <footer>
            <button type="button" onClick={()=>{setDraft(null);setError('');}}>Cancel</button>
            <button className="primary" disabled={!!duplicate}><Check size={15}/>{busy?'Saving…':'Save changes'}</button>
          </footer>
        </fieldset>
      </form>:!searching&&locked?<div className="k-card k-lock"><LockKeyhole/><p>Identity details are hidden until you reveal them.</p>
        <button onClick={()=>setRevealed(true)}>Reveal identity</button></div>:<>
        {!searching&&revealed&&<button onClick={()=>setRevealed(false)}>Hide identity</button>}
        {shown.map((section,i)=><article className="k-card" key={section.group+'/'+section.key+'/'+searching}>
          <details open={searching||group==='gather'||i===0||section.group!=='identity'&&(hasCvUse(used,section.key)||hasCvUse(website,section.key))}>
            <summary><ChevronRight size={15}/>{searching&&groups.find(g=>g.id===section.group)?.name+' · '}{section.title}{section.group!=='identity'&&<UsageTags used={used} website={website} path={section.key}/>}</summary>
            <div className="k-content"><KnowledgeField value={section.value} path={section.key} used={section.group==='identity'?undefined:used} website={section.group==='identity'?undefined:website}/></div>
          </details>
          <button className="k-pencil" aria-label={'Edit '+section.title} onClick={()=>edit(section)}><Pencil size={13}/>Edit</button>
        </article>)}
        {!shown.length&&<p className="k-status">{searching?'No matching knowledge.':'No entries yet.'}</p>}
      </>}
    </section>
  </main>;
}


