import {formatSalaryRange,knowledgeLabel,type KnowledgeValue,isRecord,historyFieldEntries} from '@/lib/knowledge';
import {safeUrl} from '@/lib/model';
import {renderSummary} from '@/app/cv/markdown';

export function hasCvUse(used:Set<string>|undefined,path:string){
 return !!used&&[...used].some(key=>key===path||key.startsWith(path+'.'));
}
type UseProps={used?:Set<string>;website?:Set<string>;path:string};
export function UsageTags({used,website,path}:UseProps){
 return <>
  {hasCvUse(used,path)&&<span className="k-cv-badge" title="Used by CV">CV</span>}
  {hasCvUse(website,path)&&<span className="k-website-badge" title="Used by the website. Saving this field updates the public CV after the site cache refreshes.">Website</span>}
 </>;
}
const recordTitles:Record<string,string>={employment_history:'employer',education_history:'course',projects:'name',skills:'label'};

export default function KnowledgeField({value,path='',used,website}:{value:KnowledgeValue;path?:string;used?:Set<string>;website?:Set<string>}){
 if(value===null)return <span className="knowledge-note">Not provided</span>;
 if(typeof value==='boolean')return <span>{value?'Yes':'No'}</span>;
 if(typeof value==='number')return <span>{value}</span>;
 if(typeof value==='string'){
  const url=/\s/.test(value.trim())?undefined:safeUrl(value);
  if(url)return <a href={url} target="_blank" rel="noreferrer">{value}</a>;
  return <div className="k-markdown" dangerouslySetInnerHTML={{__html:renderSummary(value.replaceAll('\\n','\n'))}}/>;
 }
 if(Array.isArray(value)){
  if(!value.length)return <span className="knowledge-note">None recorded</span>;
  const titleKey=recordTitles[path];
  if(titleKey&&value.every(isRecord))return <div className="k-records">{value.map((item,i)=>{
   const itemPath=path+'.'+i, title=item[titleKey];
   const details=Object.fromEntries(Object.entries(item).filter(([key])=>key!==titleKey));
   return <div className="k-record" key={i}><h3>{typeof title==='string'&&title?title:path==='employment_history'&&typeof item.role==='string'?item.role:'Record '+(i+1)} <UsageTags used={used} website={website} path={itemPath}/></h3>
    <KnowledgeField value={details} path={itemPath} used={used} website={website}/></div>;
  })}</div>;
  const tags=path.startsWith('skills.')&&value.every(item=>typeof item==='string');
  return <ul className={tags?'k-tags':'knowledge-list'}>{value.map((item,i)=><li key={i} className={tags&&hasCvUse(used,path+'.'+i)?'k-tag-cv':undefined}><KnowledgeField value={item} path={path+'.'+i} used={used} website={website}/><UsageTags used={used} website={website} path={path+'.'+i}/></li>)}</ul>;
 }
 const history=path.match(/^(employment_history|education_history)\.\d+$/)?.[1];
 const entries=(history==='employment_history'||history==='education_history'?historyFieldEntries(value,history):Object.entries(value)).filter(([key])=>key!=='cv_id'&&!(path==='education'&&key==='average_scale'&&typeof value.average_self_reported_out_of_10==='number'));
 const salaryOrder=['clt_brl','pj_brl','international_usd','internship_brl'];
 if(entries.every(([key])=>salaryOrder.includes(key)))entries.sort(([a],[b])=>salaryOrder.indexOf(a)-salaryOrder.indexOf(b));
 const displayValue=(key:string,item:KnowledgeValue)=>{
  if(path==='education'&&key==='average_self_reported_out_of_10'&&typeof item==='number'&&typeof value.average_scale==='number')return item.toFixed(1)+'/'+value.average_scale;
  if(history==='education_history'&&key==='end_date'&&typeof item==='string'&&/^\d{4}-\d{2}$/.test(item)&&value.status==='Cursando'){
    return new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(item+'-01T00:00:00Z'));
  }
  return formatSalaryRange(key,item);
 };
 return entries.length?<dl className="knowledge-fields">{entries.map(([key,item])=><div key={key}><dt>{path==='background'&&key==='en'?'Summary':history==='education_history'&&key==='end_date'&&value.status==='Cursando'?'Expected graduation':knowledgeLabel(key)} <UsageTags used={used} website={website} path={path+'.'+key}/></dt><dd>{displayValue(key,item)??<KnowledgeField value={item} path={path+'.'+key} used={used} website={website}/>}</dd></div>)}</dl>:<span className="knowledge-note">None recorded</span>;
}


