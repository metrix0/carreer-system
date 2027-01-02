import {currentEducationHeading,draftFrom,draftPeriod,type Draft,type Locale,type DraftDates,type DraftJob,type DraftSchool,type DraftProject} from './draft';
import type {KnowledgeValue} from '../../lib/knowledge';
import {localized,publicationRows,publicationSkills,publicationText,translatedItems,historyPeriod,validHistoryDate} from '../../lib/publication.mjs';

type Value=KnowledgeValue;
type Obj=Record<string,Value>;
type Section='education_history'|'employment_history'|'projects';
const locales=['en','pt'] as const;
const sections=['education_history','employment_history','projects'] as const;
const obj=(v:unknown):Obj=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const get=(source:Obj,path:string)=>path.split('.').reduce<unknown>((value,k)=>obj(value)[k],source);
const scalars={name:'candidate',
 phone:'contact.phone',email:'contact.recruitment_email',portfolio:'contact.portfolio',
 linkedin:'contact.linkedin',github:'contact.github'} as const;
const rowFields={education_history:['course','institution','period'],employment_history:['role','employer','period','responsibilities'],projects:['name','description','url','responsibilities','stack']} as const;
type DraftRecord={ref:string;[key:string]:string|string[]|DraftDates|undefined};
function build(source:Obj,updatedAt:string,locale:Locale,used?:Set<string>):Draft{
 const mark=(path:string,value:unknown)=>{if(value!==''&&value!==undefined&&value!==null&&(!Array.isArray(value)||value.length))used?.add(path);};
 const read=(path:string)=>{
  const value=get(source,path);mark(path,value);return str(localized(source,locale,value));
 };
 const root=Object.fromEntries(Object.entries(scalars).map(([field,path])=>[field,read(path)]));
 const textRows=(field:string)=>publicationText(source,'cv',field,locale).map(({value,index})=>{
  mark('background.'+field+'.'+index,value);return str(value);
 });
 const headline=textRows('headline'),summary=textRows('summary');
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
     const dates:DraftDates=validHistoryDate(row.start_date) ? {start_date:str(row.start_date),end_date:str(row.end_date)} : {period:str(period.value)};
     if(dates.period===undefined && draftPeriod(dates,locale)!==period.value)dates.labelOverride=str(period.value);
     result.dates=dates;
     continue;
    }
    const value=row[key];
    const translated=localized(source,locale,value);
    if(key==='responsibilities'||key==='stack'){
     result[key]=translatedItems(source,locale,value).flatMap((item,itemIndex)=>{
      const entry=str(item);if(!entry)return [];
      mark(section+'.'+index+'.'+key+'.'+itemIndex,entry);return [entry];
     });
    }else{result[key]=str(translated);mark(section+'.'+index+'.'+key,result[key]);}
   }
   if(section==='education_history'&&str(row.status))result.status=str(row.status);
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
  (locale==='pt'?'Média: '+average.toFixed(1).replace('.',','):'Average: '+average.toFixed(1))+'/'+(typeof scale==='number'?scale:10):'';
 if(grade){mark('education.average_self_reported_out_of_10',average);mark('education.average_scale',scale);}
 const draft={...base,...root,headline,summary,groups,languages,grade,
  education:projected.education_history as DraftSchool[],
  experience:projected.employment_history as DraftJob[],
  projects:projected.projects as DraftProject[]};
 if(used){
  const educationHeading=currentEducationHeading(draft);
  if(educationHeading?.ref)used.add(educationHeading.ref+'.status');
 }
 return draft;
}
export function cvProfiles(raw:unknown){
 const payload=obj(raw),source=obj(payload.source);
 const expected=str(payload.revision),updatedAt=str(payload.updated_at);
 if(!expected||!updatedAt||!Object.hasOwn(payload,'source'))throw Error('Invalid canonical CV source');
 const profile={en:build(source,updatedAt,'en'),pt:build(source,updatedAt,'pt')};
 return {base:profile,profile,expected,source,updatedAt};
}
export function cvUsedPaths(knowledge:Obj){
 const paths=new Set<string>();
 for(const locale of locales)build(knowledge,'2027-01-01T00:00:00Z',locale,paths);
 return paths;
}

// Compatibility DTO for the existing V1 tailoring protocol, with no contact
// secrets or raw Knowledge. Its copy of the summary is output-only; the PDF
// itself always receives the ordered Draft arrays.
export function cvGenerationProfile(snapshot:ReturnType<typeof cvProfiles>){
 const {profile:{en:d},source,updatedAt}=snapshot;
 const english=str(get(source,'languages.english'));
 const level=english.match(/^(?:Fluent English|English \(fluent\))/i)?'Fluent':english;
 return {
  version:1,updated_at:updatedAt,name:d.name,summary:d.summary.join('\n'),
  city:str(get(source,'location.city')),country:str(get(source,'location.country')),
  portfolio:d.portfolio,linkedin:d.linkedin,github:d.github,
  experience:d.experience.map(({role,employer,dates,responsibilities})=>({role,employer,period:draftPeriod(dates,'en'),responsibilities})),
  projects:d.projects.map(({name,description,stack})=>({name,description,stack})),
  education:d.education.map(({course,institution,dates})=>({course,institution,period:draftPeriod(dates,'en')})),
  skills:d.groups.flatMap(group=>group.items),english:level,
 };
}
