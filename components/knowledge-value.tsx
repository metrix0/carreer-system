import {formatSalaryRange,knowledgeLabel,type KnowledgeValue,isRecord} from '@/lib/knowledge';
import {safeUrl} from '@/lib/model';

export function hasCvUse(used:Set<string>|undefined,path:string){
 return !!used&&[...used].some(key=>key===path||key.startsWith(path+'.'));
}
const CvTag=()=> <span className="k-cv-badge" title="Used by CV">CV</span>;
const recordTitles:Record<string,string>={employment_history:'employer',education_history:'course',projects:'name'};

export default function KnowledgeField({value,path='',used}:{value:KnowledgeValue;path?:string;used?:Set<string>}){
 if(value===null)return <span className="knowledge-note">Not provided</span>;
 if(typeof value==='boolean')return <span>{value?'Yes':'No'}</span>;
 if(typeof value==='number')return <span>{value}</span>;
 if(typeof value==='string'){
  const url=safeUrl(value);
  if(path.startsWith('source_documents.')&&path.endsWith('.text'))return <details className="k-original"><summary>View original document text</summary><span className="knowledge-template">{value}</span></details>;
  return url?<a href={url} target="_blank" rel="noreferrer">{value}</a>:<span className="knowledge-template">{value.replaceAll('\\n','\n')}</span>;
 }
 if(Array.isArray(value)){
  if(!value.length)return <span className="knowledge-note">None recorded</span>;
  const titleKey=recordTitles[path];
  if(titleKey&&value.every(isRecord))return <div className="k-records">{value.map((item,i)=>{
   const itemPath=path+'.'+i, title=item[titleKey];
   const details=Object.fromEntries(Object.entries(item).filter(([key])=>key!==titleKey));
   return <div className="k-record" key={i}><h3>{typeof title==='string'&&title?title:'Record '+(i+1)} {hasCvUse(used,itemPath)&&<CvTag/>}</h3>
    <KnowledgeField value={details} path={itemPath} used={used}/></div>;
  })}</div>;
  const tags=path.startsWith('skills.')&&value.every(item=>typeof item==='string');
  return <ul className={tags?'k-tags':'knowledge-list'}>{value.map((item,i)=><li key={i} className={tags&&hasCvUse(used,path+'.'+i)?'k-tag-cv':undefined}><KnowledgeField value={item} path={path+'.'+i} used={used}/>{used?.has(path+'.'+i)&&<CvTag/>}</li>)}</ul>;
 }
 const entries=Object.entries(value).filter(([key])=>key!=='cv_id');
 const salaryOrder=['clt_brl','pj_brl','international_usd','internship_brl'];
 if(entries.every(([key])=>salaryOrder.includes(key)))entries.sort(([a],[b])=>salaryOrder.indexOf(a)-salaryOrder.indexOf(b));
 return entries.length?<dl className="knowledge-fields">{entries.map(([key,item])=><div key={key}><dt>{path==='background'&&key==='en'?'Summary':knowledgeLabel(key)} {hasCvUse(used,path+'.'+key)&&<CvTag/>}</dt><dd>{formatSalaryRange(key,item)??<KnowledgeField value={item} path={path+'.'+key} used={used}/>}</dd></div>)}</dl>:<span className="knowledge-note">None recorded</span>;
}
