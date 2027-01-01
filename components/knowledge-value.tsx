import {isRecord,formatSalaryRange,knowledgeLabel,type KnowledgeValue} from '@/lib/knowledge';
import {safeUrl} from '@/lib/model';

const salaryOrder=['clt_brl','pj_brl','international_usd','internship_brl'];
const recordTitleKeys=['employer','name','institution','entry','key','course','category'];
const string=(v:KnowledgeValue)=>typeof v==='string'?v:'';
function recordHeading(item:Record<string,KnowledgeValue>){
 const key=recordTitleKeys.find(k=>string(item[k]));
 if(!key)return null;
 const second=key==='employer'&&string(item.role)?'role':key==='institution'&&string(item.course)?'course':null;
 const name=key==='key'?knowledgeLabel(string(item[key])):string(item[key]);
 const heading=second?name+' · '+string(item[second]):name;
 return {heading,fields:Object.fromEntries(Object.entries(item).filter(([k])=>k!==key&&k!==second))};
}

export default function KnowledgeField({value,field}:{value:KnowledgeValue;field?:string}){
 if(value===null)return <span className="knowledge-note">Not provided</span>;
 if(typeof value==='boolean')return <span>{value?'Yes':'No'}</span>;
 if(typeof value==='number')return <span>{value}</span>;
 if(typeof value==='string'){
  const url=safeUrl(value);
  if(url)return <a href={url} target="_blank" rel="noreferrer">{value}</a>;
  if(field==='text'&&value.length>500)return <details className="k-original"><summary>View original CV text</summary><span className="knowledge-template">{value.replaceAll('\\n','\n')}</span></details>;
  return <span className="knowledge-template">{value.replaceAll('\\n','\n')}</span>;
 }
 if(Array.isArray(value)){
  if(!value.length)return <span className="knowledge-note">None recorded</span>;
  const salary=field?formatSalaryRange(field,value):null;
  if(salary)return <strong className="k-salary">{salary}</strong>;
  const records=value.map(v=>isRecord(v)?recordHeading(v):null);
  if(records.every(r=>r!==null))return <div className="k-records">{records.map((r,i)=><section key={i} className="k-record">
   <h3>{r!.heading}</h3><KnowledgeField value={r!.fields}/>
  </section>)}</div>;
  if(value.every(v=>typeof v==='string'&&v.length<45&&!v.includes('\n')&&!safeUrl(v)))return <ul className="k-tags">{value.map((v,i)=><li key={i}>{v as string}</li>)}</ul>;
  return <ul className="knowledge-list">{value.map((item,i)=><li key={i}><KnowledgeField value={item}/></li>)}</ul>;
 }
 const entries=Object.entries(value);
 if(entries.every(([key])=>salaryOrder.includes(key)))entries.sort(([a],[b])=>salaryOrder.indexOf(a)-salaryOrder.indexOf(b));
 return entries.length?<dl className="knowledge-fields">{entries.map(([key,item])=><div key={key}><dt>{knowledgeLabel(key)}</dt><dd><KnowledgeField value={item} field={key}/></dd></div>)}</dl>:<span className="knowledge-note">None recorded</span>;
}
