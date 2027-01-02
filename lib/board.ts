import { safeUrl, type Application, type Task } from './model';

export type Job = Application & {
  cv_id?: string;
  in_trash?: boolean;
  last_activity_at?: string;
  importance: number | null;
  portal: string | null;
  contract_type: string | null;
  requirements: string | null;
  importance_reason: string | null;
};
export type Action = Task & { positive_at?: string | null };
export type Portal = {
  portal: string;
  state: 'active' | 'login' | 'offline' | 'blocked';
  url: string;
  checked_at: string;
  reason: string;
};
export type Board = { jobs: Job[]; actions: Action[]; portals: Portal[]; emailScan?: string | null };
export type Lane = 'Jobs' | 'Followed up';
export type Entry = { job: Job; messages: Action[]; flags: Action[] };
export type SortKey = 'company' | 'position' | 'importance' | 'date' | 'created_at' | 'portal';
export const lanes: Lane[] = ['Jobs', 'Followed up'];
export const zone = 'America/Sao_Paulo';
const dateFormat = new Intl.DateTimeFormat('en-CA', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
export const day = (date: Date) => dateFormat.format(date);

export function progress(jobs: Job[], now = new Date()) {
  const current = day(now).slice(0,7);
  const first = new Date(current+'-01T12:00:00Z');
  first.setUTCMonth(first.getUTCMonth()-5);
  const start = day(first).slice(0,7);
  let month = 0, six = 0;
  for (const job of jobs) {
    if (job.source_key.startsWith("synthetic:") || !job.submission_verified || !job.submitted_at) continue;
    const at = new Date(job.submitted_at);
    if (!Number.isFinite(+at) || at > now) continue;
    const key = day(at).slice(0,7);
    if (key === current) month++;
    if (key >= start) six++;
  }
  return {month,six};
}

export function sessionState(p: Portal, now=Date.now()){
  if (p.state !== 'active') return p.state;
  const age = now-Date.parse(p.checked_at);
  return age >= 0 && age < 3600000 ? 'active' : 'stale';
}

export function portalHealth(portals:Portal[],failed:boolean,now=Date.now()){
  const issues=portals.filter(p=>sessionState(p,now)!=='active');
  return {issues, warning:failed||issues.length>0};
}

export function entries(board: Board, archive: boolean, query: string, stars: string, trash = false) {
  const rows: Record<Lane, Entry[]> = {Jobs:[],'Followed up':[]};
  const tasks = new Map<string, Action[]>();
  for (const t of board.actions) {
    if (!t.application_id || t.notes.startsWith('[dismissed]')) continue;
    const list = tasks.get(t.application_id) ?? [];
    list.push(t);
    tasks.set(t.application_id,list);
  }
  for (const job of board.jobs) {
    if (trash ? !job.in_trash : job.in_trash || (job.outcome !== 'active') !== archive) continue;
    if (stars && String(job.importance) !== stars) continue;
    const linked = tasks.get(job.id) ?? [];
    if (![job.company,job.position,job.portal,job.requirements,job.source_url,...linked.map(t=>t.title)].join(' ').toLowerCase().includes(query.trim().toLowerCase())) continue;
    const messages = linked.filter(t=>t.positive_at && t.gmail_thread_id && safeUrl(t.url)?.startsWith('https://mail.google.com/'))
      .sort((a,b)=>Date.parse(b.positive_at!)-Date.parse(a.positive_at!));
    const row = {job,messages,flags:linked.filter(t=>t.status!=='completed')};
    if (messages.length) rows['Followed up'].push(row);
    rows.Jobs.push(row);
  }
  return rows;
}

export function flaggedRows(rows: Record<Lane, Entry[]>) {
  const Jobs=rows.Jobs.filter(({job,flags})=>flags.length || (job.importance===5 && !job.submission_verified && job.outcome==='active'));
  return {Jobs,'Followed up':Jobs.filter(row=>row.messages.length)};
}

export function dateFor(row: Entry, lane: Lane) {
  return lane==='Jobs' ? row.job.submitted_at : row.messages[0]?.positive_at;
}

export function ordered(rows: Entry[], lane: Lane, key: SortKey|null, ascending: boolean) {
  const defaultJobs=lane==='Jobs' && !key;
  key??=lane==='Jobs'?'created_at':'date';
  const get = (row: Entry) => key==='date' ? dateFor(row,lane) : row.job[key];
  return [...rows].sort((a,b)=>{
    if(lane==='Jobs'){
      const applied=Number(a.job.submission_verified)-Number(b.job.submission_verified);
      if(applied)return applied;
      if(defaultJobs&&a.job.submission_verified){
        const timestamp=(job:Job)=>job.submitted_at?Date.parse(job.submitted_at):0;
        return timestamp(a.job)-timestamp(b.job);
      }
    }
    const x=get(a), y=get(b);
    if (x==null || y==null) return Number(x==null)-Number(y==null);
    const diff=typeof x==='number' && typeof y==='number' ? x-y : key==='date'||key==='created_at' ? Date.parse(String(x))-Date.parse(String(y)) : String(x).localeCompare(String(y));
    return diff*(ascending?1:-1) || a.job.company.localeCompare(b.job.company);
  });
}

export async function pages<T>(fetchPage:(from:number,to:number)=>Promise<T[]>, size=500) {
  const all:T[]=[];
  for (;;) {
    const batch=await fetchPage(all.length,all.length+size-1);
    all.push(...batch);
    if (batch.length < size) return all;
  }
}
