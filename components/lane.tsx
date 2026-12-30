import {Fragment,useState} from 'react';
import {ArrowDown,ArrowUp,ArrowUpDown,ChevronRight,ExternalLink,Flag,Inbox,Mail,Send,Star} from 'lucide-react';
import {dateFor, ordered, type Entry,type Lane,type SortKey,type Job} from '@/lib/board';
import {dateLabel,safeUrl} from '@/lib/model';
import {sharedBrowserUrl} from '@/lib/shared-browser';
import SubmissionDetails from './submission-details';

type Props={lane:Lane;rows:Entry[];edit:(job:Job,receipt:boolean)=>void;archive:(job:Job)=>void;demo:boolean};
const icons={Gather:Inbox,Apply:Send,'Followed up':Mail};
const empty={Gather:'No opportunities here yet.',Apply:'No verified submissions here yet.','Followed up':'No positive replies here yet.'};

function Stars({value}:{value:number|null}){
  if(value==null)return <span className="tag">Unrated</span>;
  return <span className="stars" aria-label={value+' of 5 stars'} title={value+' of 5 stars'}>
    {[1,2,3,4,5].map(n=><Star key={n} size={13} strokeWidth={1.6} fill="currentColor" className={n<=value?'gold':''}/>)}
  </span>;
}

export default function LaneTable({lane,rows,edit,archive,demo}:Props){
  const gathering=lane==='Gather', followed=lane==='Followed up';
  const [sort,setSort]=useState<{key:SortKey;asc:boolean}>({key:gathering?'importance':'date',asc:false});
  const [expanded,setExpanded]=useState<string|null>(null);
  const [limit,setLimit]=useState(40);
  const sorted=ordered(rows,lane,sort.key,sort.asc);
  const Icon=icons[lane];
  function header(key:SortKey,title:string){
    const active=sort.key===key, Arrow=active?(sort.asc?ArrowUp:ArrowDown):ArrowUpDown;
    return <button className={active?'sorted':''} aria-label={'Sort by '+title} title={'Sort by '+title} onClick={()=>setSort({key,asc:active?!sort.asc:key==='company'||key==='position'||gathering&&key==='date'})}>{title}<Arrow size={11}/></button>;
  }
  return <section className="lane" aria-label={lane}>
    <div className="laneTitle"><span className="symbol"><Icon size={18}/></span><h2>{lane}</h2><span className="count">{rows.length}</span></div>
    <div className="scroll"><table><thead><tr>
      <th><div className="sortpair">{header('company','Company')}<span>/</span>{header('position','Role')}</div></th>
      <th>{header('importance','Stars')}</th><th>{header('date',gathering?'Due':followed?'Reply':'Sent')}</th>
    </tr></thead><tbody>
    {sorted.slice(0,limit).map(row=>{
      const {job,flags,messages}=row;
      const open=expanded===job.id;
      const url=safeUrl(job.source_url);
      const shared=sharedBrowserUrl(job.source_url);
      const date=dateFor(row,lane);
      const manual=job.importance===5&&gathering;
      return <Fragment key={job.id}>
        <tr className={'summary '+(open?'open':'')} onClick={()=>setExpanded(open?null:job.id)}>
          <td><button aria-expanded={open} className="job"><ChevronRight size={14}/><span><strong>{job.company}</strong><span className="role">{job.position}</span>
            {manual?<span className="manual"><Flag size={11} fill="currentColor"/>Manual only</span>:flags.length>0?<span className="flag">{flags[0].title}</span>:null}
          </span></button></td>
          <td><Stars value={job.importance}/></td>
          <td>{date?dateLabel(date):'—'}{followed&&<a className="mail" href={messages[0].url} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}><Mail size={13}/>Email</a>}</td>
        </tr>
        {open&&<tr><td colSpan={3} className="details">
          <div className="links">{url&&<a href={url} target="_blank" rel="noreferrer">Posting <ExternalLink size={13}/></a>}{!demo&&shared&&<a href={shared}>Shared browser</a>}</div>
          {messages.map(t=><p key={t.id}><a href={t.url} target="_blank" rel="noreferrer">{t.title} ↗</a> · {dateLabel(t.positive_at!)}{t.deadline?' · Due '+dateLabel(t.deadline):''}</p>)}
          <dl>{[['Status',job.outcome==='active'?job.stage:job.outcome],['Portal',job.portal],['Workplace',job.remote],['Contract',job.contract_type],['Pay',job.salary],['Requirements',job.requirements],['Eligibility',job.eligibility],['Rating reason',job.importance_reason],['Next step',job.next_action],['Notes',job.notes],['Receipt',job.confirmation]].map(([k,v])=>v?<div key={k}><dt>{k}</dt><dd>{v}</dd></div>:null)}</dl>
          {flags.filter(t=>!t.positive_at).map(t=><p key={t.id}>{t.responsible} · {t.title}{t.deadline?' · '+dateLabel(t.deadline):''}</p>)}
          <SubmissionDetails application={job}/>
          <div className="tools">
            <button onClick={()=>edit(job,false)}>Edit job</button>
            {!job.submission_verified&&job.importance!==null&&job.outcome==='active'&&<button onClick={()=>edit(job,true)}>Record submission</button>}
            <button onClick={()=>archive(job)}>{job.outcome==='active'?'Archive':'Restore'}</button>
          </div>
        </td></tr>}
      </Fragment>;
    })}
    </tbody></table>
    {!rows.length&&<p className="empty">{empty[lane]}</p>}
    {rows.length>limit&&<button className="more" onClick={()=>setLimit(limit+40)}>Show more · {rows.length-limit} left</button>}
    </div>
  </section>;
}
