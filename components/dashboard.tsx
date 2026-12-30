'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {BookOpen,FileText,Flag,LogOut,Plus,Radar,RefreshCw,Search,Wifi} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {entries,lanes,progress,sessionState,type Board,type Job,type Action} from '@/lib/board';
import {dateLabel,safeUrl,sortTasks} from '@/lib/model';
import {completeAction,loadBoard,saveJob} from '@/lib/tracker';
import {preview} from '@/lib/preview';
import Dialog from './dialog';
import Knowledge from './knowledge';
import JobForm from './job-form';
import LaneTable from './lane';

function Brand(){return <div className="brand"><Radar size={25}/>Career Radar</div>;}

export default function Dashboard(){
  const [user,setUser]=useState<string|null|undefined>(undefined);
  const [demo,setDemo]=useState(false);
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange((_,session)=>setUser(session?.user.id??null));
    return ()=>data.subscription.unsubscribe();
  },[]);
  if(user===undefined)return <main className="auth"><Brand/></main>;
  if(!user&&!demo)return <SignIn explore={()=>setDemo(true)}/>;
  return <Workspace key={demo?'demo':user} demo={demo} exit={()=>setDemo(false)}/>;
}

function Workspace({demo,exit}:{demo:boolean;exit:()=>void}){
  const [board,setBoard]=useState<Board>(()=>demo?preview():{jobs:[],actions:[],portals:[]});
  const [error,setError]=useState(''),[loading,setLoading]=useState(!demo);
  const [query,setQuery]=useState(''),[stars,setStars]=useState(''),[archive,setArchive]=useState(false);
  const [panel,setPanel]=useState<'knowledge'|'flags'|'sessions'|null>(null);
  const [form,setForm]=useState<{job:Job|null;receipt:boolean}|null>(null);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    if(demo)return;
    const token=++generation.current;
    setLoading(true);
    try{
      const next=await loadBoard();
      if(token===generation.current){setBoard(next);setError('');}
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'Could not load the dashboard.');}
    finally{if(token===generation.current)setLoading(false);}
  },[demo]);
  useEffect(()=>{
    void refresh();
    window.addEventListener('focus',refresh);
    const timer=setInterval(refresh,60000);
    return ()=>{generation.current++;window.removeEventListener('focus',refresh);clearInterval(timer);};
  },[refresh]);

  async function save(job:Job|null,changes:Partial<Job>){
    if(changes.source_url&&board.jobs.some(j=>j.id!==job?.id&&safeUrl(j.source_url)===changes.source_url))throw new Error('This posting is already registered.');
    const updated=await saveJob(job,changes,demo);
    generation.current++;setLoading(false);
    setBoard(b=>({...b,jobs:job?b.jobs.map(j=>j.id===updated.id?updated:j):[updated,...b.jobs]}));
    if(!job){setArchive(false);setStars('');setQuery('');}
  }

  async function archiveJob(job:Job){
    try{await save(job,{outcome:job.outcome==='active'?'closed':'active'});}
    catch(e){setError(e instanceof Error?e.message:'Could not update job.');}
  }

  async function finish(t:Action){
    try{
      const updated=await completeAction(t,demo);
      generation.current++;setLoading(false);
      setBoard(b=>({...b,actions:b.actions.map(a=>a.id===updated.id?updated:a)}));
    }catch(e){setError(e instanceof Error?e.message:'Could not complete action.');setPanel(null);}
  }

  const rows=entries(board,archive,query,stars);
  const counts=progress(board.jobs);
  const manual=board.jobs.filter(j=>j.importance===5&&!j.submission_verified&&j.outcome==='active');
  const flags=sortTasks(board.actions.filter(t=>t.status!=='completed'&&!t.notes.startsWith('[dismissed]')));
  const portals=board.portals;
  const issues=portals.filter(p=>['login','offline','blocked'].includes(p.state));
  const close=()=>setPanel(null);
  return <>
    <header><Brand/>{demo&&<span className="tag">Preview · Sample data</span>}
      <div className="tools">
        <button onClick={()=>setPanel('knowledge')}><BookOpen size={16}/>Knowledge</button>
        <button className="primary" disabled title="CV generation is not connected yet"><FileText size={16}/>Generate CV</button>
        <button className="plain" title={demo?'Exit preview':'Sign out'} aria-label={demo?'Exit preview':'Sign out'} onClick={async()=>{
          if(demo)exit();else if((await supabase.auth.signOut()).error)setError('Could not sign out. Try again.');
        }}><LogOut size={17}/></button>
      </div>
    </header>
    <main className="workspace">
      <div className="overview">
        <div><h1>Applications</h1><div className="progress"><strong>{counts.month} / 200</strong> this month <progress max={200} value={counts.month}/><span title="This calendar month and the previous five">{counts.six} / 1,200 in six months</span></div></div>
        <button className="sessions" onClick={()=>setPanel('sessions')}>
          <Wifi size={15}/>Portals
          {!portals.length?' · Unchecked':portals.slice(0,4).map(p=><span key={p.portal} title={sessionState(p)}><i className={sessionState(p)}/>{p.portal}</span>)}
          {portals.length>4&&' +'+(portals.length-4)}
          {!!issues.length&&<strong>{issues.length} {issues.length===1?'needs':'need'} attention</strong>}
        </button>
      </div>
      <div className="bar">
        <div className="tools">
          <label className="search"><Search size={16}/><input type="search" aria-label="Search jobs" placeholder="Search jobs…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <select aria-label="Importance filter" value={stars} onChange={e=>setStars(e.target.value)}><option value="">All ratings</option>{[5,4,3,2,1,0].map(n=><option key={n} value={n}>{n} stars{n===5?' · Manual':''}</option>)}<option value="null">Unrated</option></select>
          <select aria-label="Job status" value={archive?'archive':'active'} onChange={e=>setArchive(e.target.value==='archive')}><option value="active">Active</option><option value="archive">Archive</option></select>
        </div>
        <div className="tools">
          {!demo&&<button aria-label="Refresh" disabled={loading} onClick={refresh}><RefreshCw size={15}/></button>}
          <button onClick={()=>setPanel('flags')}><Flag size={15}/>Flags {manual.length+flags.length}</button>
          <button className="primary" onClick={()=>setForm({job:null,receipt:false})}><Plus size={16}/>Add job</button>
        </div>
      </div>
      {error&&<p role="alert">{error}</p>}
      {loading&&!board.jobs.length?<p role="status">Loading jobs…</p>:<div className="board">{lanes.map(lane=>
        <LaneTable key={lane} lane={lane} demo={demo} rows={rows[lane]} edit={(job,receipt)=>setForm({job,receipt})} archive={archiveJob}/>
      )}</div>}
    </main>
    {panel==='knowledge'&&<Knowledge demo={demo} onClose={close}/>}
    {panel==='sessions'&&<Dialog title="Portal sessions" onClose={close}>
      <p>Agents record session checks during Gather and Apply. Active checks expire after one hour.</p>
      {!portals.length&&<p>No sessions checked yet.</p>}
      {portals.map(p=><div key={p.portal} className="item"><span><a href={safeUrl(p.url)} target="_blank" rel="noreferrer">{p.portal} ↗</a><small>{new Date(p.checked_at).toLocaleString()} · {p.reason}</small></span><span><i className={sessionState(p)}/>{sessionState(p)}</span></div>)}
    </Dialog>}
    {panel==='flags'&&<Dialog title="Flags" onClose={close}>
      <h3>Manual applications · {manual.length}</h3>
      {manual.map(j=><div key={j.id} className="item"><span>{j.company} · {j.position}<small>{dateLabel(j.deadline)}</small></span><button onClick={()=>{setQuery(j.company);setStars('5');setArchive(false);close();}}>View job</button></div>)}
      <h3>Open actions · {flags.length}</h3>
      {flags.map(t=><div key={t.id} className="item"><span>{board.jobs.find(j=>j.id===t.application_id)?.company} · {t.title}<small>{t.responsible} · {dateLabel(t.deadline)} {t.notes}</small>{safeUrl(t.url)&&<a href={safeUrl(t.url)} target="_blank" rel="noreferrer">Open ↗</a>}</span>
        <button onClick={()=>finish(t)}>Done</button></div>)}
    </Dialog>}
    {form&&<JobForm {...form} close={()=>setForm(null)} save={changes=>save(form.job,changes)}/>}
  </>;
}

function SignIn({explore}:{explore:()=>void}){
  const [magic,setMagic]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  return <main className="auth"><div className="signin"><Brand/><h1>Sign in</h1>
    <form onSubmit={async e=>{
      e.preventDefault();setMessage('');setBusy(true);
      const f=new FormData(e.currentTarget),email=String(f.get('email')).trim();
      try{
        const {error}=magic?await supabase.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:location.origin}}):
          await supabase.auth.signInWithPassword({email,password:String(f.get('password'))});
        if(error)setMessage(error.message);else if(magic)setMessage('Check your email for a sign-in link.');
      }catch{setMessage('Unable to sign in. Try again.');}finally{setBusy(false);}
    }}>
      <label>Email address<input type="email" name="email" required autoComplete="email"/></label>
      {!magic&&<label>Password<input type="password" name="password" required autoComplete="current-password"/></label>}
      {message&&<p role="status">{message}</p>}
      <button disabled={busy} className="primary">{busy?'Please wait…':magic?'Send sign-in link':'Sign in'}</button>
    </form>
    <button className="plain" onClick={()=>{setMagic(!magic);setMessage('');}}>{magic?'Use password':'Sign in with an email link'}</button>
    <button onClick={explore}>Explore the dashboard</button>
  </div></main>;
}
