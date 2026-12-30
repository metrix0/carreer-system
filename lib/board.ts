import { safeUrl, type Application, type Task } from './model';

export type Job = Application & {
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
export type Board = { jobs: Job[]; actions: Action[]; portals: Portal[] };
export type Lane = 'Gather' | 'Apply' | 'Followed up';
export type Entry = { job: Job; messages: Action[]; flags: Action[] };
export type SortKey = 'company' | 'position' | 'importance' | 'date' | 'created_at' | 'portal';
export const lanes: Lane[] = ['Gather', 'Apply', 'Followed up'];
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
    if (!job.submission_verified || !job.submitted_at) continue;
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

export function canShowSamples(board:Board,loaded:boolean){
  return loaded && !board.jobs.length && !board.actions.length;
}

export function entries(board: Board, archive: boolean, query: string, stars: string) {
  const rows: Record<Lane, Entry[]> = {Gather:[],Apply:[],'Followed up':[]};
  const tasks = new Map<string, Action[]>();
  for (const t of board.actions) {
    if (!t.application_id || t.notes.startsWith('[dismissed]')) continue;
    const list = tasks.get(t.application_id) ?? [];
    list.push(t);
    tasks.set(t.application_id,list);
  }
  for (const job of board.jobs) {
    if ((job.outcome !== 'active') !== archive) continue;
    if (stars && String(job.importance) !== stars) continue;
    const linked = tasks.get(job.id) ?? [];
    if (![job.company,job.position,job.portal,job.requirements,job.source_url,...linked.map(t=>t.title)].join(' ').toLowerCase().includes(query.trim().toLowerCase())) continue;
    const messages = linked.filter(t=>t.positive_at && t.gmail_thread_id && safeUrl(t.url)?.startsWith('https://mail.google.com/'))
      .sort((a,b)=>Date.parse(b.positive_at!)-Date.parse(a.positive_at!));
    const row = {job,messages,flags:linked.filter(t=>t.status!=='completed')};
    if (messages.length) rows['Followed up'].push(row);
    if (job.submission_verified) rows.Apply.push(row);
    else if (!messages.length) rows.Gather.push(row);
  }
  return rows;
}

export function dateFor(row: Entry, lane: Lane) {
  return lane==='Gather' ? row.job.deadline : lane==='Apply' ? row.job.submitted_at : row.messages[0]?.positive_at;
}

export function ordered(rows: Entry[], lane: Lane, key: SortKey, ascending: boolean) {
  const get = (row: Entry) => key==='date' ? dateFor(row,lane) : row.job[key];
  return [...rows].sort((a,b)=>{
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
