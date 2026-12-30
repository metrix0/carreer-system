const stages = ['discovered','subscribed','screening','interview','offer','hired'] as const;
type Stage = typeof stages[number];
export type Application = {id:string; source_key:string; company:string; position:string; stage:Stage; outcome:'active'|'rejected'|'closed'|'excluded'; salary:string; remote:string; eligibility:string; deadline:string|null; source_url:string; next_action:string; responsible:string; submitted_at:string|null; submission_verified:boolean; confirmation:string; notes:string; created_at:string; updated_at:string; submission_details?:unknown};
export type Task = {id:string; application_id:string|null; title:string; status:'blocked'|'pending'|'completed'; last_stage:Stage|null; responsible:string; deadline:string|null; url:string; notes:string; created_at:string; completed_at:string|null; gmail_thread_id?:string|null};
const rank = (s:Stage|null) => s===null ? -1 : stages.indexOf(s);
export function sortTasks(tasks:Task[]) { return [...tasks].sort((a,b)=> rank(b.last_stage)-rank(a.last_stage) || (a.deadline||'9999').localeCompare(b.deadline||'9999') || a.created_at.localeCompare(b.created_at)); }
export function safeUrl(url:string) {try {const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.href:undefined;}catch{return undefined;}}
export function dateLabel(value:string|null){return value?new Date(value.length===10?value+'T12:00:00-03:00':value).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'America/Sao_Paulo'}):'No deadline';}
