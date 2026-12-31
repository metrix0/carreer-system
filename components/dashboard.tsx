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
        <LaneTable key={lane} lane={lane} rows={rows[lane]} edit={(job,receipt)=>setForm({job,receipt})} archive={archiveJob} finish={finish}/>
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

type SignInStep = 'password' | 'email' | 'code';

function SignIn(){
  const [step,setStep]=useState<SignInStep>('password');
  const [email,setEmail]=useState(''),[code,setCode]=useState('');
  const [includesCode,setIncludesCode]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const emailField=useRef<HTMLInputElement>(null),codeField=useRef<HTMLInputElement>(null);

  function show(next:SignInStep){
    setStep(next);setCode('');setError('');setNotice('');
  }

  async function authenticate(action:SignInStep,password=''){
    if(busy)return;
    setError('');setNotice('');setBusy(true);
    const address=email.trim();
    try{
      if(action==='email'){
        let direct=false;
        if(location.origin==='https://carreer.johnvitor.com'){
          const delivery=await supabase.functions.invoke('send-sign-in-email',{body:{email:address},timeout:20000});
          if(delivery.error||!['email','supabase'].includes(delivery.data?.delivery)){
            setError('Could not send the sign-in email. Try again in a minute.');
            return;
          }
          direct=delivery.data.delivery==='email';
        }
        const {error}=direct?{error:null}:await supabase.auth.signInWithOtp({
          email:address,options:{shouldCreateUser:false,emailRedirectTo:location.origin}
        });
        if(error)setError(error.status===429?'Please wait before requesting another email.':'Could not send the sign-in email. Check the address and try again.');
        else{
          setIncludesCode(direct);
          show('code');
          if(step==='code'){setNotice('Use the latest email. Allow a minute between requests.');codeField.current?.focus();}
        }
      }else if(action==='code'){
        const {error}=await supabase.auth.verifyOtp({email:address,token:code,type:'email'});
        if(error){
          setError(error.status===429?'Too many attempts. Please wait and try again.':
            error.code==='otp_expired'?'Invalid or expired code. Try again or request a new email.':'Could not verify the code. Try again.');
          codeField.current?.focus();
          codeField.current?.select();
        }
      }else{
        const {error}=await supabase.auth.signInWithPassword({email:address,password});
        if(error)setError(error.message);
      }
    }catch{setError('Unable to sign in. Try again.');}finally{setBusy(false);}
  }

  return <main className="auth"><div className="signin"><Brand/><h1>{step==='code'?'Check your email':'Sign in'}</h1>
    <form onSubmit={e=>{
      e.preventDefault();
      void authenticate(step,String(new FormData(e.currentTarget).get('password')??''));
    }}>
      {step==='code'?<>
        <p id="code-help">{includesCode?<>Enter the code sent to <strong>{email}</strong> or open the link in the same email.</>:
          <>Open the sign-in link sent to <strong>{email}</strong>. If the email includes a code, you can enter it here instead.</>}</p>
        <label>One-time code<input ref={codeField} name="code" type="text" autoFocus required readOnly={busy}
          aria-describedby="code-help" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
          title="Enter the 6 to 10 digits from your email" value={code}
          onChange={e=>{setCode(e.target.value.replace(/[\s-]/g,''));setError('');}}/></label>
      </>:<label>Email address<input ref={emailField} type="email" name="email" required readOnly={busy}
        autoComplete="email" value={email} onChange={e=>{setEmail(e.target.value);setError('');}}/></label>}
      {step==='password'&&<label>Password<input type="password" name="password" required readOnly={busy} autoComplete="current-password"/></label>}
      {error&&<p role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      <button disabled={busy} className="primary">{busy?'Please wait…':step==='code'?'Verify code':step==='email'?'Send sign-in email':'Sign in'}</button>
    </form>
    {step==='email'&&<button className="plain" disabled={busy} onClick={()=>{if(emailField.current?.reportValidity())show('code');}}>I already have a code</button>}
    {step==='code'&&<div className="tools">
      <button className="plain" disabled={busy} onClick={()=>void authenticate('email')}>Resend email</button>
      <button className="plain" disabled={busy} onClick={()=>show('email')}>Change email</button>
    </div>}
    <button className="plain" disabled={busy} onClick={()=>show(step==='password'?'email':'password')}>
      {step==='password'?'Use email code or link':'Use password'}
    </button>
  </div></main>;
}
