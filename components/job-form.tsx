import {useState,type FormEvent} from 'react';
import {Plus, X} from 'lucide-react';
import {day,type Job} from '@/lib/board';
import {safeUrl} from '@/lib/model';
import {readSubmissionDetails} from '@/lib/submission-details';
import Dialog from './dialog';

type Props={
  job:Job|null;
  receipt:boolean;
  close:()=>void;
  save:(changes:Partial<Job>)=>Promise<void>;
};

export default function JobForm({job,receipt,close,save}:Props){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [fields,setFields]=useState<number[]>([]);
  const [rating,setRating]=useState(job?.importance??-1);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const value=(key:string)=>String(f.get(key)??'').trim();
    setBusy(true);
    try {
      if(receipt){
        const answers=fields.map(id=>({question:value('q'+id),answer:value('a'+id)}));
        const details={custom_answers:answers,other_answers:[]};
        if(answers.length && readSubmissionDetails(details)?.customAnswers.length!==answers.length)
          throw new Error('Remove empty or private fields before saving.');
        const now=new Date();
        const submitted_at=value('date')===day(now)?now.toISOString():value('date')+'T00:00:00-03:00';
        await save({submission_verified:true,submitted_at,stage:'subscribed',
          confirmation:value('confirmation')||(job?.source_key.startsWith('synthetic:')?'Synthetic receipt':'Owner confirmed receipt of application acknowledgement'),
          ...(answers.length?{submission_details:details}:{})});
      }else{
        const url=safeUrl(value('source_url'));
        if(!url || new URL(url).username || new URL(url).password)throw new Error('Enter the public posting URL.');
        if(rating<0) throw new Error('Rate this opportunity first.');
        const data=Object.fromEntries(keys.map(([key])=>[key,value(key)]));
        if(Object.values(data).some(v=>!v))throw new Error('Fill in the required job details.');
        await save({...data,source_url:url,deadline:value('deadline')||null,importance:rating});
      }
      close();
    }catch(e){setError(e instanceof Error?e.message:'Could not save.');}
    finally{setBusy(false);}
  }
  return <Dialog title={receipt?'Mark as applied':job?'Edit opportunity':'Add opportunity'} onClose={close}>
    <form onSubmit={submit}>
      {receipt?<><p>{job?.company} · {job?.position}</p>
        <p>Confirm that the employer or portal acknowledged your application. This only updates your tracker.</p>
        <label>Applied at<input name="date" type="date" required max={day(new Date())} defaultValue={day(new Date())}/></label>
        <details><summary>Receipt and form answers (optional)</summary>
        <label>Confirmation reference<input name="confirmation" placeholder="Receipt ID or confirmation link"/></label>
        <h3>Form answers</h3><p>Omit sensitive details, contact information and credentials.</p>
        {fields.map(id=><div key={id} className="inline"><input required aria-label="Field label" name={'q'+id} placeholder="Field label"/><input required aria-label="Answer" name={'a'+id} placeholder="Answer"/><button type="button" aria-label="Remove field" onClick={()=>setFields(fields.filter(n=>n!==id))}><X size={16}/></button></div>)}
        <button type="button" onClick={()=>setFields([...fields,(fields.at(-1)??0)+1])}><Plus size={15}/>Add field</button></details>
      </>:<>
        <label>Importance<select required value={rating<0?'':rating} onChange={e=>setRating(e.target.value===''?-1:Number(e.target.value))}>
          <option value="">Choose 0–5 stars</option>{[0,1,2,3,4,5].map(n=><option key={n} value={n}>{n} / 5 {n===5?'· Fill for review, owner submits':''}</option>)}
        </select></label>
        <div className="fields">{keys.map(([key,label,hint])=><label key={key}>{label}
          {key==='requirements'||key==='importance_reason'?<textarea name={key} required defaultValue={String(job?.[key]??'')}/>:
          <input name={key} required placeholder={hint} type={key==='source_url'?'url':'text'} defaultValue={String(job?.[key]??'')}/>}</label>)}
          <label>Deadline (optional)<input name="deadline" type="date" defaultValue={job?.deadline??''}/></label>
        </div></>}
      {error&&<p role="alert">{error}</p>}
      <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':receipt?'Confirm applied':'Save opportunity'}</button></footer>
    </form>
  </Dialog>;
}

const keys=[
  ['company','Company',''],['position','Job title',''],['source_url','Posting URL','https://…'],['portal','Portal',''],
  ['remote','Location / remote policy',''],['contract_type','Contract','Unknown if undisclosed'],
  ['salary','Pay','Unknown if undisclosed'],['eligibility','Eligibility',''],
  ['requirements','Key requirements',''],['importance_reason','Reason for rating','']
] as const;
