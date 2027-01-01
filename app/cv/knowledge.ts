import {draftFrom,type Draft,type Locale} from './draft';
import type {KnowledgeValue} from '../../lib/knowledge';
import {localized,publicationRows,publicationSkills,publicationText,translatedItems,historyPeriod} from '../../lib/publication.mjs';

type Value=KnowledgeValue;
type Obj=Record<string,Value>;
type Section='education_history'|'employment_history'|'projects';
const locales=['en','pt'] as const;
const sections=['education_history','employment_history','projects'] as const;
const obj=(v:unknown):Obj=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const list=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const get=(source:Obj,path:string)=>path.split('.').reduce<unknown>((value,k)=>obj(value)[k],source);
const scalars={name:'candidate',
 phone:'contact.phone',email:'contact.recruitment_email',portfolio:'contact.portfolio',
 linkedin:'contact.linkedin',github:'contact.github'} as const;
const rowFields={education_history:['course','institution','period'],employment_history:['role','employer','period','responsibilities'],projects:['name','description','url','responsibilities','stack']} as const;
type DraftRecord={metric?:string;[key:string]:string|undefined};
function build(source:Obj,updatedAt:string,locale:Locale,used?:Set<string>):Draft{
 const mark=(path:string,value:unknown)=>{if(value!==''&&value!==undefined&&value!==null&&(!Array.isArray(value)||value.length))used?.add(path);};
 const read=(path:string)=>{
  const value=get(source,path);mark(path,value);return str(localized(source,locale,value));
 };
 const root=Object.fromEntries(Object.entries(scalars).map(([field,path])=>[field,read(path)]));
 const textRows=(field:string,separator:string)=>publicationText(source,'cv',field,locale).map(({value,index})=>{
  mark('background.'+field+'.'+index,value);return str(value);
 }).join(separator);
 const headline=textRows('headline',' | '),summary=textRows('summary','\n');
 const country=str(get(source,'location.country'));mark('location.country',country);
 const groups=publicationSkills(source,'cv',locale).map(({index:groupIndex,label,items}:{index:number;label:string;items:{value:string;index:number}[]})=>{
  mark('skills.'+groupIndex+'.label',label);return {label,items:items.map(({value,index})=>{
  mark('skills.'+groupIndex+'.items.'+index,value);return str(localized(source,locale,value))||value;
 })};});
 const projected={} as Record<Section,DraftRecord[]>;
 for(const section of sections){
  projected[section]=publicationRows(source,'cv',section).map(({row,index})=>{
   const result:DraftRecord={ref:section+'.'+index};
   for(const key of rowFields[section]){
    if(key==='period'){
     const period=historyPeriod(source,locale,row);
     for(const field of period.fields)mark(section+'.'+index+'.'+field,row[field]);
     result.period=str(period.value);
     continue;
    }
    const value=row[key];mark(section+'.'+index+'.'+key,value);
    const translated=localized(source,locale,value);
    if(key==='responsibilities')result.details=list(translatedItems(source,locale,value)).join('\n');
    else if(key==='stack')result[key]=list(translatedItems(source,locale,value)).join(', ');
    else result[key]=str(translated);
   }
   if(section==='projects'){
    const metric=str(obj(row.metrics).current_candidate_confirmed);mark(section+'.'+index+'.metrics.current_candidate_confirmed',metric);
    result.metric=str(localized(source,locale,metric));
   }
   return result;
  });
 }
 const raw={version:1,updated_at:updatedAt,country,...root,headline,summary};
 const base=draftFrom(raw,locale);
 const languages=read('languages.english');
 const average=get(source,'education.average_self_reported_out_of_10'),scale=get(source,'education.average_scale');
 const grade=obj(source.cv_usage).show_grade===true&&typeof average==='number'?
  (locale==='pt'?'Média: '+String(average).replace('.',','):'Average: '+average)+'/'+(typeof scale==='number'?scale:10):'';
 if(grade){mark('education.average_self_reported_out_of_10',average);mark('education.average_scale',scale);}
 return {...base,...root,headline,summary,groups,languages,grade,
  education:projected.education_history as Draft['education'],
  experience:projected.employment_history as Draft['experience'],
  projects:projected.projects as Draft['projects']};
}
export function cvProfiles(raw:unknown){
 const payload=obj(raw),source=obj(payload.source);
 const expected=str(payload.revision),updatedAt=str(payload.updated_at);
 if(!expected||!updatedAt||!Object.hasOwn(payload,'source'))throw Error('Invalid canonical CV source');
 const profile={en:build(source,updatedAt,'en'),pt:build(source,updatedAt,'pt')};
 return {base:profile,profile,expected,source};
}
export function cvUsedPaths(knowledge:Obj){
 const paths=new Set<string>();
 for(const locale of locales)build(knowledge,'2027-01-01T00:00:00Z',locale,paths);
 return paths;
}
