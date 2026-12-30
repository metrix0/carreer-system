import {supabase} from './supabase';
import {pages, type Job, type Action, type Portal, type Board} from './board';

const columns = 'id,source_key,company,position,stage,outcome,score,salary,remote,eligibility,deadline,source_url,next_action,responsible,submitted_at,submission_verified,confirmation,notes,source_status,created_at,updated_at,importance,portal,contract_type,requirements,importance_reason,submission_details:source_data->submission_details';

async function read<T>(table:string, fields:string, order='id'){
  return pages<T>(async (from,to)=>{
    const {data,error}=await supabase.from(table).select(fields).order(order).range(from,to);
    if(error) throw new Error(error.message);
    return data as unknown as T[];
  });
}

export async function loadBoard():Promise<Board>{
  const [jobs,actions,portals]=await Promise.all([
    read<Job>('applications',columns),read<Action>('tasks','*'),read<Portal>('portal_sessions','*','portal')
  ]);
  return {jobs,actions,portals};
}

export async function saveJob(job:Job|null, changes:Partial<Job>, demo:boolean) {
  const {submission_details,...fields}=changes;
  const insert={...fields,source_key:'web:'+changes.source_url};
  if(demo){
    const stamp=new Date().toISOString();
    return {...(job??{...insert,id:crypto.randomUUID(),stage:'discovered',outcome:'active',score:0,submission_verified:false,created_at:stamp,notes:''}),...changes,updated_at:stamp} as Job;
  }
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

export async function completeAction(task:Action,demo:boolean){
  const changes={status:'completed' as const,completed_at:new Date().toISOString()};
  if(demo) return {...task,...changes};
  const {data,error}=await supabase.from('tasks').update(changes).eq('id',task.id).eq('status',task.status).eq('title',task.title).select().single();
  if (error) throw new Error('Could not complete this action. Refresh and retry.');
  return data as Action;
}
