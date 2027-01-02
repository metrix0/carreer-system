import {Fragment,useState} from 'react';
import {ArrowDown,ArrowUp,Check,CircleCheck,ChevronRight,ExternalLink,Flag,Inbox,Mail,Star} from 'lucide-react';
import {dateFor,ordered,zone,type Action,type Entry,type Lane,type SortKey,type Job} from '@/lib/board';
import {dateLabel,safeUrl} from '@/lib/model';
import {sharedBrowserUrl} from '@/lib/shared-browser';
import SubmissionDetails from './submission-details';

type Props={finish:(task:Action)=>void;lane:Lane;rows:Entry[];edit:(job:Job,receipt:boolean)=>void;archive:(job:Job)=>void;emailScan?:string|null};
const fullDate=new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium'});
const scanDate=new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium',timeStyle:'short'});
function Timestamp({value}:{value?:string|null}){
  if(!value)return <>—</>;
  return <time dateTime={value} title={fullDate.format(new Date(value))}>{dateLabel(value)}</time>;
}

function Stars({value,manual}:{value:number|null;manual:boolean}){
  if(value==null)return <span title="Unrated">—</span>;
  const text=value+' of 5 stars'+(manual?' · Owner submits':'');
  return <span className={'stars'+(manual?' manual':'')} aria-label={text} title={text}>
    <Star size={12} fill={value?'currentColor':'none'}/>{value}{manual&&<Flag size={10} fill="currentColor"/>}
  </span>;
}

function JobDetails({row,edit,archive,finish}:{row:Entry}&Pick<Props,'edit'|'archive'|'finish'>){
  const {job,messages,flags}=row;
  const synthetic=job.source_key.startsWith("synthetic:");
  const url=safeUrl(job.source_url), shared=sharedBrowserUrl(job.source_url);
  const extra=[
    ['Company',job.company],['Role',job.position],['Portal',job.portal],
    ['Status',job.outcome!=='active'?job.outcome:job.stage==='subscribed'?'Applied':job.stage],
    ['Requirements',job.requirements],['Eligibility',job.eligibility],
    ['Rating reason',job.importance_reason],['Next step',job.next_action],
    ['Notes',job.notes],['Receipt',job.confirmation]
  ];
  return <>
    <dl className="essentials">
      <div><dt>Salary</dt><dd>{job.salary&&job.salary!=='UNKNOWN'?job.salary:'Not disclosed'}</dd></div>
      <div><dt>Location / remote</dt><dd>{job.remote||'Unknown'}</dd></div>
      {job.contract_type&&<div><dt>Contract</dt><dd>{job.contract_type}</dd></div>}
      {job.deadline&&!job.submission_verified&&<div><dt>Deadline</dt><dd>{dateLabel(job.deadline)}</dd></div>}
    </dl>
    <div className="links">
      {job.importance===5&&!job.submission_verified&&<span className="manual"><Flag size={12}/> Owner submits{job.next_action&&' · '+job.next_action}</span>}
      {!synthetic&&job.cv_id&&<a href={'/review-cv?id='+encodeURIComponent(job.cv_id)} target="_blank" rel="noreferrer">View CV <ExternalLink size={12}/></a>}
      {!synthetic&&url&&<a href={url} target="_blank" rel="noreferrer">Posting <ExternalLink size={12}/></a>}
      {!synthetic&&shared&&<a href={shared}>Shared browser</a>}
      {messages.map(t=><span key={t.id}>{synthetic?t.title:<a href={t.url} target="_blank" rel="noreferrer">{t.title} ↗</a>}{t.deadline?' · Due '+dateLabel(t.deadline):''}</span>)}
    </div>
    {flags.map(t=><div key={t.id} className="item"><div><strong>{t.title}</strong>
      <small>{t.responsible}{t.deadline?' · Due '+dateLabel(t.deadline):''} {t.notes}</small>
      {!synthetic&&!t.positive_at&&safeUrl(t.url)&&<a href={safeUrl(t.url)} target="_blank" rel="noreferrer">Open ↗</a>}</div>
      <button onClick={()=>finish(t)}>Done</button></div>)}
    <details className="more-info">
      <summary>Ver mais</summary>
      <dl className="extra">{extra.map(([k,v])=>v?<div key={k}><dt>{k}</dt><dd>{v}</dd></div>:null)}</dl>
      <SubmissionDetails application={job}/>
      <div className="tools">
        <button onClick={()=>edit(job,false)}>Edit job</button>
        <button onClick={()=>archive(job)}>{job.outcome==='active'?'Archive':'Restore'}</button>
      </div>
    </details>
  </>;
}

export default function LaneTable({lane,rows,edit,archive,finish,emailScan}:Props){
  const jobs=lane==='Jobs';
  const [sort,setSort]=useState<{key:SortKey|null;asc:boolean}>({key:jobs?null:'date',asc:false});
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
  const sorted=ordered(rows,lane,sort.key,sort.asc);
  const Icon=jobs?Inbox:Mail;
  function toggle(id:string){
    setExpanded(prev=>{
      const next=new Set(prev);
      if(!next.delete(id))next.add(id);
      return next;
    });
  }
  function header(key:SortKey,title:string){
    const active=sort.key===key, Arrow=sort.asc?ArrowUp:ArrowDown;
    return <th scope="col" className={'col-'+key} aria-sort={active?(sort.asc?'ascending':'descending'):undefined}>
      <button className={active?'sorted':''} aria-label={'Sort by '+title} title={'Sort by '+title}
        onClick={()=>setSort({key,asc:active?!sort.asc:key==='company'||key==='position'||key==='portal'})}>
        {title}{active&&<Arrow size={11}/>}
      </button>
    </th>;
  }
  return <section className={'lane '+(jobs?'jobs':'replies')} aria-label={lane}>
    <div className="laneTitle"><span className="symbol"><Icon size={18}/></span><h2>{lane}</h2><span className="count">{rows.length}</span>
      {jobs&&sort.key&&<button className="plain reset-sort" onClick={()=>setSort({key:null,asc:false})}>Reset sort</button>}
    </div>
    <table aria-label={lane}><thead><tr>
      {header('company','Company')}{header('position','Role')}{header('importance','Stars')}
      {jobs&&header('portal','Portal')}
      {jobs&&header('created_at','Gathered at')}
      {header('date',jobs?'Applied at':'Replied at')}
      {!jobs&&<th className="col-mail" scope="col">Email</th>}
    </tr></thead><tbody>
    {sorted.map((row,index)=>{
      const {job,messages}=row;
      const open=expanded.has(job.id);
      const applied=job.submission_verified;
      const manual=job.importance===5&&!applied;
      const start=jobs&&applied&&(index===0||!sorted[index-1].job.submission_verified);
      return <Fragment key={job.id}>
        {start&&<tr className="applied-divider"><td colSpan={6}><div><CircleCheck size={15}/>Applied <span>{sorted.length-index}</span></div></td></tr>}
        <tr className={open?'summary open':'summary'} onClick={()=>toggle(job.id)}>
          <td><button aria-expanded={open} className="job" title={job.company} aria-label={job.company+' · '+job.position+(manual?' · Owner submits':'')}><ChevronRight size={12}/><span>{job.company}</span></button></td>
          <td className="role" title={job.position}><span>{job.position}</span></td>
          <td><Stars value={job.importance} manual={manual}/>{!manual&&row.flags.length>0&&<Flag className="action-flag" size={10} aria-label="Open action"/>}</td>
          {jobs&&<td className="source" title={job.portal??''}>{job.portal||'—'}</td>}
          {jobs&&<td className="date"><Timestamp value={job.created_at}/></td>}
          <td className="date">{jobs&&!applied&&job.outcome==='active'?
            <button className="mark-applied" title={'Record a manual application for '+job.company}
              onClick={e=>{e.stopPropagation();edit(job,true);}}>Applied</button>:
            <span className={jobs&&applied?'applied-date':''}>{jobs&&applied&&<Check size={12} aria-label="Applied"/>}<Timestamp value={dateFor(row,lane)}/></span>}
          </td>
          {!jobs&&<td className="email-cell">{job.source_key.startsWith("synthetic:")?<span className="mail" title={messages[0].title}><Mail size={15}/></span>:<a className="mail" aria-label={'Open email from '+job.company} title={messages[0].title} href={messages[0].url} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}><Mail size={15}/></a>}</td>}
        </tr>
        {open&&<tr><td colSpan={jobs?6:5} className="details">
          <JobDetails {...{row,edit,archive,finish}}/>
        </td></tr>}
      </Fragment>;
    })}
    </tbody></table>
    {!rows.length&&<p className="empty">{jobs?'No jobs here yet.':'No positive replies here yet.'}</p>}
    {!jobs&&<p className="email-scan" aria-live="polite">
      {emailScan?<><span>Gmail checked through</span> <time dateTime={emailScan}>{scanDate.format(new Date(emailScan))}</time> <span>(São Paulo)</span></>:
        emailScan===null?'No Gmail scan recorded yet.':'Gmail scan marker unavailable.'}
    </p>}
  </section>;
}
