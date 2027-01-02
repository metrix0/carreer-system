'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {BookOpen,Flag,LogOut,Plus,Radar,RefreshCw,Trash2,Undo2,Wifi,WifiOff} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import {entries,flaggedRows,lanes,progress,portalHealth,sessionState,type Board,type Job,type Action} from '@/lib/board';
import {dateLabel,safeUrl,sortTasks} from '@/lib/model';
import {completeAction,loadBoard,saveJob} from '@/lib/tracker';
import Dialog from './dialog';
import JobForm from './job-form';
import LaneTable from './lane';
import Filters from './filters';
import GenerateCv from './generate-cv';

function Brand(){return <div className="brand"><Radar size={25}/>Career Radar</div>;}

export default function Dashboard(){
  const [user,setUser]=useState<string|null|undefined>(undefined);
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange((_,session)=>setUser(session?.user.id??null));
    return ()=>data.subscription.unsubscribe();
  },[]);
  if(user===undefined)return <main className="auth"><Brand/></main>;
  if(!user)return <SignIn/>;
  return <Workspace key={user}/>;
}

function Workspace(){
  const [board,setBoard]=useState<Board>({jobs:[],actions:[],portals:[]});
  const [sync,setSync]=useState<'initial'|'ok'|'failed'>('initial');
  const [error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [query,setQuery]=useState(''),[stars,setStars]=useState(''),[archive,setArchive]=useState(false);
  const [panel,setPanel]=useState<'sessions'|null>(null);
  const [flagged,setFlagged]=useState(false),[trash,setTrash]=useState(false);
  const [form,setForm]=useState<{job:Job|null;receipt:boolean}|null>(null);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const token=++generation.current;
    setLoading(true);
    try{
      const next=await loadBoard();
      if(token===generation.current){setBoard(next);setError('');setSync('ok');}
    }catch(e){if(token===generation.current){setSync('failed');setError(e instanceof Error?e.message:'Could not load the dashboard.');}}
    finally{if(token===generation.current)setLoading(false);}
  },[]);
  useEffect(()=>{
    void refresh();
    window.addEventListener('focus',refresh);
    const timer=setInterval(refresh,60000);
    return ()=>{generation.current++;window.removeEventListener('focus',refresh);clearInterval(timer);};
  },[refresh]);

  async function save(job:Job|null,changes:Partial<Job>){
    if(changes.source_url&&board.jobs.some(j=>j.id!==job?.id&&safeUrl(j.source_url)===changes.source_url))throw new Error('This posting is already registered.');
    const updated=await saveJob(job,changes);
    generation.current++;setLoading(false);
    setBoard(b=>({...b,jobs:job?b.jobs.map(j=>j.id===updated.id?{...updated,cv_id:j.cv_id}:j):[updated,...b.jobs]}));
    if(!job){setTrash(false);setFlagged(false);setArchive(false);setStars('');setQuery('');}
  }

  async function archiveJob(job:Job){
    try{await save(job,{outcome:job.outcome==='active'?'closed':'active'});}
    catch(e){setError(e instanceof Error?e.message:'Could not update job.');}
  }

  async function finish(t:Action){
    try{
      const updated=await completeAction(t);
      generation.current++;setLoading(false);
      setBoard(b=>({...b,actions:b.actions.map(a=>a.id===updated.id?updated:a)}));
    }catch(e){setError(e instanceof Error?e.message:'Could not complete action.');setPanel(null);}
  }

  async function restore(job:Job){
    try{await save(job,{updated_at:new Date().toISOString()});}
    catch(e){setError(e instanceof Error?e.message:'Could not restore this job.');}
  }

  const {month}=progress(board.jobs);
  const all=entries(board,archive,query,stars,trash);
  const flaggedJobs=flaggedRows(all);
  const unlinked=archive||stars?[]:sortTasks(board.actions.filter(t=>!t.application_id&&t.status!=='completed'&&!t.notes.startsWith('[dismissed]')&&t.title.toLowerCase().includes(query.trim().toLowerCase())));
  const flagCount=flaggedJobs.Jobs.length+unlinked.length;
  const rows=flagged?flaggedJobs:all;
  const portals=board.portals;
  const {issues,warning}=portalHealth(portals,sync==='failed');
  const close=()=>setPanel(null);
  return <>
    <header><Brand/>
      <div className="monthly-goal" title="Verified applications this month · São Paulo time">
        <span>This month <strong>{sync==='initial'?'…':month} / 200</strong></span>
        <progress aria-label="Monthly application goal" max={200} value={Math.min(month,200)}/>
      </div>
      <div className="tools">
        <a className="nav-button" href="/knowledge"><BookOpen size={16}/>Knowledge</a>
        <GenerateCv jobs={board.jobs}/>
        <button className="plain" title="Sign out" aria-label="Sign out" onClick={async()=>{
          if((await supabase.auth.signOut()).error)setError('Could not sign out. Try again.');
        }}><LogOut size={17}/></button>
      </div>
    </header>
    <main className="workspace">
      <div className="bar">
        <div className="tools">
          <button className={'sessions'+(warning?' warning':'')} onClick={()=>setPanel('sessions')} aria-live="polite">
            {warning?<WifiOff size={16}/>:<Wifi size={16}/>}Portals
            {sync==='failed'?<strong>Check failed</strong>:!portals.length?(loading?' · Checking':' · Unchecked'):<>
              {[...issues,...portals.filter(p=>!issues.includes(p))].slice(0,4).map(p=><span key={p.portal} title={sessionState(p)}><i className={sessionState(p)}/>{p.portal}</span>)}
              {portals.length>4&&' +'+(portals.length-4)}
              {!!issues.length&&<strong>{issues.length} {issues.length===1?'needs':'need'} attention</strong>}
            </>}
          </button>
        </div>
        <div className="tools">
          <button aria-label="Refresh" disabled={loading} onClick={refresh}><RefreshCw size={15}/></button>
          <Filters {...{query,stars,archive,trash,setQuery,setStars,setArchive}}/>
          {!trash&&<button className="flag-filter" aria-label={'Flagged jobs and actions, '+flagCount} title="Filter flagged jobs and actions" aria-pressed={flagged}
            onClick={()=>setFlagged(!flagged)}><Flag size={15} fill={flagged?'currentColor':'none'}/>{flagCount}</button>}
          <button aria-label="Trash" title="Trash" aria-pressed={trash} onClick={()=>{setFlagged(false);setTrash(!trash);}}><Trash2 size={16}/></button>
          <button className="primary" onClick={()=>setForm({job:null,receipt:false})}><Plus size={16}/>Add job</button>
        </div>
      </div>
      {error&&<p role="alert">{error}</p>}
      {flagged&&unlinked.length>0&&<section className="lane standalone">
        <h2>Unmatched actions</h2>
        {unlinked.map(t=><div key={t.id} className="item"><div>{t.title}<small>{t.responsible} · {dateLabel(t.deadline)} {t.notes}</small>
          {!t.gmail_thread_id?.startsWith('synthetic_')&&safeUrl(t.url)&&<a href={safeUrl(t.url)} target="_blank" rel="noreferrer">Open ↗</a>}</div>
          <button onClick={()=>finish(t)}>Done</button></div>)}
      </section>}
      {sync==='initial'?<p role="status">Loading jobs…</p>:trash?<section className="lane standalone">
        <div className="tools"><Trash2 size={17}/><h2>Trash</h2><span className="count">{rows.Jobs.length}</span>
          <button className="plain" onClick={()=>setTrash(false)}>Back to jobs</button></div>
        <p>Applications and positive replies move here after 60 days without updates. Restoring keeps the job’s previous status.</p>
        {!rows.Jobs.length&&<p className="empty">{stars||query?'No matching jobs in Trash.':'Trash is empty.'}</p>}
        {rows.Jobs.map(({job})=><div key={job.id} className="item">
          <div><strong>{job.company}</strong> · {job.position}
            <small>Last update {new Date(job.last_activity_at??job.updated_at).toLocaleDateString('en-GB')} · {job.outcome==='active'?'Active':'Archive'}</small></div>
          <button onClick={()=>restore(job)}><Undo2 size={14}/>Restore</button>
        </div>)}
      </section>:<div className="board">{lanes.map(lane=>
        <LaneTable key={lane} lane={lane} rows={rows[lane]} emailScan={sync==='ok'?board.emailScan:undefined}
          edit={(job,receipt)=>setForm({job,receipt})} archive={archiveJob} finish={finish}/>
      )}</div>}
    </main>
    {panel==='sessions'&&<Dialog title="Portal sessions" onClose={close}>
      {sync==='failed'&&<p role="alert">Portal checks could not be refreshed. Previous results may be outdated.</p>}
      <p>Agents record session checks during Gather and Apply. Active checks expire after one hour.</p>
      {!portals.length&&<p>No sessions checked yet.</p>}
      {portals.map(p=><div key={p.portal} className="item"><span><a href={safeUrl(p.url)} target="_blank" rel="noreferrer">{p.portal} ↗</a><small>{new Date(p.checked_at).toLocaleString()} · {p.reason}</small></span><span><i className={sessionState(p)}/>{sessionState(p)}</span></div>)}
    </Dialog>}
    {form&&<JobForm {...form} close={()=>setForm(null)} save={changes=>save(form.job,changes)}/>}
  </>;
}

function SignIn(){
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
  </div></main>;
}
