import {supabase} from './supabase';
import {pages, type Job, type Action, type Portal, type Board} from './board';

const columns = 'id,source_key,company,position,stage,outcome,salary,remote,eligibility,deadline,source_url,next_action,responsible,submitted_at,submission_verified,confirmation,notes,created_at,updated_at,importance,portal,contract_type,requirements,importance_reason,submission_details:source_data->submission_details';

async function read<T>(table:string, fields:string, order='id'){
  return pages<T>(async (from,to)=>{
    const {data,error}=await supabase.from(table).select(fields).order(order).range(from,to);
    if(error) throw new Error(error.message);
    return data as unknown as T[];
  });
}

export async function loadBoard():Promise<Board>{
  const [jobs,actions,portals,cvs,scan]=await Promise.all([
    read<Job>('dashboard_jobs','*'),read<Action>('tasks','*'),read<Portal>('portal_sessions','*','portal'),
    read<{id:string;application_id:string;created_at:string}>('application_cvs','id,application_id,created_at'),
    Promise.resolve(supabase.rpc('get_follow_up_scan')).catch(()=>null)
  ]);
  const latest=new Map(cvs.sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)).map(cv=>[cv.application_id,cv.id]));
  const emailScan=!scan||scan.error?undefined:scan.data as string|null;
  return {jobs:jobs.map(job=>({...job,cv_id:latest.get(job.id)})),actions,portals,emailScan};
}

export async function saveJob(job:Job|null, changes:Partial<Job>) {
  const {submission_details,...fields}=changes;
  const insert={...fields,source_key:'web:'+changes.source_url};
  const table=supabase.from('applications');
  let patch:Record<string,unknown>=fields;
  if (job && submission_details) {
    const {data,error}=await table.select('source_data').eq('id',job.id).eq('updated_at',job.updated_at).single();
    if (error) throw new Error('Job changed. Refresh and try again.');
    patch={...fields,source_data:{...data.source_data,submission_details}};
  }
  const query=job?table.update(patch).eq('id',job.id).eq('updated_at',job.updated_at):table.insert(insert);
  const result=await query.select(columns).single();
  if(result.error) throw new Error(result.error.code==='23505'?'This posting is already registered.':'Could not save. Refresh and retry. '+result.error.message);
  return result.data as unknown as Job;
}

export async function completeAction(task:Action){
  const changes={status:'completed' as const,completed_at:new Date().toISOString()};
  const {data,error}=await supabase.from('tasks').update(changes).eq('id',task.id).eq('status',task.status).eq('title',task.title).select().single();
  if (error) throw new Error('Could not complete this action. Refresh and retry.');
  return data as Action;
}
