import {formatSalaryRange,knowledgeLabel,type KnowledgeValue} from '@/lib/knowledge';
import {safeUrl} from '@/lib/model';
const CvTag=()=> <span className="k-cv-badge" title="Used by CV">CV</span>;
export default function KnowledgeField({value,path='',used}:{value:KnowledgeValue;path?:string;used?:Set<string>}){
 if(value===null)return <span className="knowledge-note">Not provided</span>;
 if(typeof value==='boolean')return <span>{value?'Yes':'No'}</span>;
 if(typeof value==='number')return <span>{value}</span>;
 if(typeof value==='string'){
  const url=safeUrl(value);
  return url?<a href={url} target="_blank" rel="noreferrer">{value}</a>:<span className="knowledge-template">{value.replaceAll('\\n','\n')}</span>;
 }
 if(Array.isArray(value))return value.length?<ul className="knowledge-list">{value.map((item,i)=><li key={i}><KnowledgeField value={item} path={path+'.'+i} used={used}/>{used?.has(path+'.'+i)&&<CvTag/>}</li>)}</ul>:<span className="knowledge-note">None recorded</span>;
 const entries=Object.entries(value).filter(([key])=>key!=='cv_id');
 const salaryOrder=['clt_brl','pj_brl','international_usd','internship_brl'];
 if(entries.every(([key])=>salaryOrder.includes(key)))entries.sort(([a],[b])=>salaryOrder.indexOf(a)-salaryOrder.indexOf(b));
 return entries.length?<dl className="knowledge-fields">{entries.map(([key,item])=><div key={key}><dt>{path==='background'&&key==='en'?'Summary':knowledgeLabel(key)} {used?.has(path+'.'+key)&&<CvTag/>}</dt><dd>{formatSalaryRange(key,item)??<KnowledgeField value={item} path={path+'.'+key} used={used}/>}</dd></div>)}</dl>:<span className="knowledge-note">None recorded</span>;
}
