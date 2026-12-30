import {Fragment,useState} from 'react';
import {ArrowDown,ArrowUp,ChevronRight,ExternalLink,Flag,Inbox,Mail,Send,Star} from 'lucide-react';
import {dateFor, ordered, zone, type Entry,type Lane,type SortKey,type Job} from '@/lib/board';
import {dateLabel,safeUrl} from '@/lib/model';
import {sharedBrowserUrl} from '@/lib/shared-browser';
import SubmissionDetails from './submission-details';

type Props={lane:Lane;rows:Entry[];edit:(job:Job,receipt:boolean)=>void;archive:(job:Job)=>void;demo:boolean;samples:boolean};
const icons={Gather:Inbox,Apply:Send,'Followed up':Mail};
const empty={Gather:'No opportunities here yet.',Apply:'No verified submissions here yet.','Followed up':'No positive replies here yet.'};

const fullDate=new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium'});
function DateCell({value}:{value?:string|null}){
  return <td className="date">{value?<time dateTime={value} title={fullDate.format(new Date(value.length===10?value+'T12:00:00Z':value))}>{dateLabel(value)}</time>:'—'}</td>;
}

function Stars({value,manual}:{value:number|null;manual:boolean}){
  if(value==null)return <span title="Unrated">—</span>;
  const text=value+' of 5 stars'+(manual?' · Manual only':'');
  return <span className={'stars'+(manual?' manual':'')} aria-label={text} title={text}>
    <Star size={12} fill={value?'currentColor':'none'}/>{value}{manual&&<Flag size={10} fill="currentColor"/>}
  </span>;
}

export default function LaneTable({lane,rows,edit,archive,demo,samples}:Props){
  const gathering=lane==='Gather', followed=lane==='Followed up';
  const [sort,setSort]=useState<{key:SortKey;asc:boolean}>({key:gathering?'importance':'date',asc:false});
  const [expanded,setExpanded]=useState<string|null>(null);
  const [limit,setLimit]=useState(40);
  const sorted=ordered(rows,lane,sort.key,sort.asc);
  const Icon=icons[lane];
  function header(key:SortKey,title:string){
    const active=sort.key===key, Arrow=sort.asc?ArrowUp:ArrowDown;
    return <th scope="col" className={'col-'+key} aria-sort={active?(sort.asc?'ascending':'descending'):undefined}>
      <button className={active?'sorted':''} aria-label={'Sort by '+title} title={'Sort by '+title} onClick={()=>setSort({key,asc:active?!sort.asc:key==='company'||key==='position'||key==='portal'||gathering&&key==='date'})}>{title}{active&&<Arrow size={11}/>}</button>
    </th>;
  }
  return <section className="lane" aria-label={lane}>
    <div className="laneTitle"><span className="symbol"><Icon size={18}/></span><h2>{lane}</h2><span className="count">{rows.length}</span></div>
    <div className="scroll"><table><thead><tr>
      {header('company','Company')}{header('position','Role')}{header('importance','Stars')}
      {gathering?header('created_at','Added'):!followed&&header('portal','Portal')}
      {header('date',gathering?'Due':followed?'Replied':'Applied')}
      {followed&&<th className="col-mail" scope="col">Email</th>}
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
          <td><button aria-expanded={open} className="job" title={job.company} aria-label={job.company+' · '+job.position+(manual?' · Manual only':'')}><ChevronRight size={12}/><span>{job.company}</span></button></td>
          <td className="role" title={job.position}><span>{job.position}</span></td>
          <td><Stars value={job.importance} manual={manual}/></td>
          {gathering?<DateCell value={job.created_at}/>:!followed&&<td className="source" title={job.portal??''}>{job.portal||'—'}</td>}
          <DateCell value={date}/>
          {followed&&<td className="email-cell">{samples||demo?<span className="mail" title={messages[0].title}><Mail size={15}/></span>:<a className="mail" aria-label={'Open email from '+job.company} title={messages[0].title} href={messages[0].url} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}><Mail size={15}/></a>}</td>}
        </tr>
        {open&&<tr><td colSpan={5} className="details">
          <h3>{job.company} · {job.position}</h3>
          <p>Added {fullDate.format(new Date(job.created_at))}{job.submitted_at?' · Applied '+fullDate.format(new Date(job.submitted_at)):''}{job.deadline?' · Due '+fullDate.format(new Date(job.deadline+'T12:00:00Z')):''}</p>
          {manual&&<p className="manual"><Flag size={12}/> Manual only</p>}
          {samples||demo?<strong>Sample opportunity</strong>:<div className="links">{url&&<a href={url} target="_blank" rel="noreferrer">Posting <ExternalLink size={13}/></a>}{shared&&<a href={shared}>Shared browser</a>}</div>}
          {messages.map(t=><p key={t.id}>{demo||samples?t.title:<a href={t.url} target="_blank" rel="noreferrer">{t.title} ↗</a>} · {dateLabel(t.positive_at!)}{t.deadline?' · Due '+dateLabel(t.deadline):''}</p>)}
          <dl>{[['Status',job.outcome==='active'?job.stage:job.outcome],['Portal',job.portal],['Workplace',job.remote],['Contract',job.contract_type],['Pay',job.salary],['Requirements',job.requirements],['Eligibility',job.eligibility],['Rating reason',job.importance_reason],['Next step',job.next_action],['Notes',job.notes],['Receipt',job.confirmation]].map(([k,v])=>v?<div key={k}><dt>{k}</dt><dd>{v}</dd></div>:null)}</dl>
          {flags.filter(t=>!t.positive_at).map(t=><p key={t.id}>{t.responsible} · {t.title}{t.deadline?' · '+dateLabel(t.deadline):''}</p>)}
          <SubmissionDetails application={job}/>
          {!samples&&<div className="tools">
            <button onClick={()=>edit(job,false)}>Edit job</button>
            {!job.submission_verified&&job.importance!==null&&job.outcome==='active'&&<button onClick={()=>edit(job,true)}>Record submission</button>}
            <button onClick={()=>archive(job)}>{job.outcome==='active'?'Archive':'Restore'}</button>
          </div>}
        </td></tr>}
      </Fragment>;
    })}
    </tbody></table>
    {!rows.length&&<p className="empty">{empty[lane]}</p>}
    {rows.length>limit&&<button className="more" onClick={()=>setLimit(limit+40)}>Show more · {rows.length-limit} left</button>}
    </div>
  </section>;
}
