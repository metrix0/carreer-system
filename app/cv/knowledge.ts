import {draftFrom,type Draft,type Locale} from './draft';
import type {KnowledgeValue} from '../../lib/knowledge';

type Value=KnowledgeValue;
type Obj=Record<string,Value>;
type Section='education_history'|'employment_history'|'projects';
type Row=Obj;
const locales=['en','pt'] as const;
const sections=['education_history','employment_history','projects'] as const;
const categories=[
  ['Frontend','Frontend',['frontend']],['Backend','Backend',['backend']],
  ['Databases','Bancos de dados',['databases']],['Programming','Programação',['programming_languages']],
  ['DevOps & tools','DevOps e ferramentas',['tools_and_infrastructure','integrations']],
  ['AI & LLMs','IA e LLMs',['ai_and_llms']],
] as const;
const skillKeys=[...new Set(categories.flatMap(c=>c[2])), 'additional_recorded_experience'] as string[];
const obj=(v:unknown):Obj=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const list=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).map(obj):[];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const split=(v:string)=>v.split('\n').map(s=>s.trim()).filter(Boolean);
const refFor=(section:Section,row:Row,i:number)=>str(row.cv_id)||section+':'+i;
const get=(source:Obj,path:string)=>path.split('.').reduce<unknown>((value,k)=>obj(value)[k],source);
function put(source:Obj,path:string,value:Value){
 const keys=path.split('.');let node=source;
 for(const key of keys.slice(0,-1)){node[key]={...obj(node[key])};node=obj(node[key]);}
 node[keys.at(-1)!]=value;
}
const scalars={name:'candidate',headline:'background.headline',summary:'background.en',
 phone:'contact.phone',email:'contact.recruitment_email',portfolio:'contact.portfolio',
 linkedin:'contact.linkedin',github:'contact.github'} as const;
const rowFields={education_history:['course','institution','period'],employment_history:['role','employer','period','responsibilities','stack','integrations'],projects:['name','description','url','responsibilities','stack']} as const;
const draftKeys={education_history:'education',employment_history:'experience',projects:'projects'} as const;
type Selection={label:string;refs:{key:string;value:string}[]}[];
type DraftRecord={ref?:string;metric?:string;[key:string]:string|undefined};
const clone=<T,>(v:T):T=>structuredClone(v);
export const cvKeys=['name','headline','phone','email','portfolio','linkedin','github','summary','languages','grade','groups','education','experience','projects'] as const;

// A translation is presentation-only, tied to an exact source value. Editing
// either editor changes the canonical fact and invalidates an older translation.
export function fingerprint(value:unknown){
 const text=JSON.stringify(value)??'null';
 let hash=2166136261;
 for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
 return (hash>>>0).toString(16);
}
function localized(source:Obj,locale:Locale,path:string,value:Value|undefined):Value|undefined{
 const entry=obj(obj(obj(obj(source.cv_usage).translations)[locale])[path]);
 return entry.hash===fingerprint(value)&&entry.value!==undefined?entry.value:value;
}
function preferences(source:Obj,locale:Locale){return obj(obj(source.cv_usage)[locale]);}
function shownRows(source:Obj,locale:Locale,section:Section){
 const all=rows(source[section]).map((row,index)=>({row,index,ref:refFor(section,row,index)}));
 const order=obj(preferences(source,locale).row_order)[section];
 if(!Array.isArray(order))return all;
 return list(order).flatMap(ref=>all.filter(item=>item.ref===ref));
}
function skillGroups(source:Obj,locale:Locale):Selection{
 const skills=obj(source.skills), saved=preferences(source,locale).skill_groups;
 if(Array.isArray(saved)){
  return rows(saved).map(group=>({label:str(group.label),refs:rows(group.refs).flatMap(r=>{
   const key=str(r.key),value=str(r.value);
   return skillKeys.includes(key)&&list(skills[key]).includes(value)?[{key,value}]:[];
  })}));
 }
 return categories.map(([en,pt,keys])=>({label:locale==='pt'?pt:en,refs:keys.flatMap(key=>
  list(skills[key]).map(value=>({key,value})))}));
}
function selected(source:Obj,locale:Locale,path:string){return !list(preferences(source,locale).hidden).includes(path);}
function cvLanguage(source:Obj,locale:Locale){
 const english=str(get(source,'languages.english'));
 if(!selected(source,locale,'languages.english')||!english)return '';
 const loc=localized(source,locale,'languages.english',english);
 return str(loc);
}
function cvGrade(source:Obj,locale:Locale){
 const average=get(source,'education.average_self_reported_out_of_10'),scale=get(source,'education.average_scale');
 if(!selected(source,locale,'education.average_self_reported_out_of_10')||typeof average!=='number')return '';
 return (locale==='pt'?'Média: '+String(average).replace('.',','):'Average: '+average)+'/'+(typeof scale==='number'?scale:10);
}
function build(source:Obj,updatedAt:string,locale:Locale,used?:Set<string>):Draft{
 const mark=(path:string,value:unknown)=>{if(value!==''&&value!==undefined&&value!==null&&(!Array.isArray(value)||value.length))used?.add(path);};
 const read=(path:string)=>{
  if(!selected(source,locale,path))return '';
  const value=get(source,path) as Value|undefined;mark(path,value);
  return str(localized(source,locale,path,value));
 };
 const root=Object.fromEntries(Object.entries(scalars).map(([field,path])=>[field,read(path)]));
 const country=str(get(source,'location.country'));mark('location.country',country);
 const groups=skillGroups(source,locale).map(({label,refs})=>({label,items:refs.map(({key,value})=>{
  const index=list(obj(source.skills)[key]).indexOf(value);mark('skills.'+key+'.'+index,value);
  return str(localized(source,locale,'skills.'+key+'.'+value,value))||value;
 })}));
 const projected={} as Record<Section,DraftRecord[]>;
 for(const section of sections){
  projected[section]=shownRows(source,locale,section).map(({row,index,ref})=>{
   const result:DraftRecord={ref};
   for(const key of rowFields[section]){
    const path=section+'.'+ref+'.'+key;
    if(!selected(source,locale,path))continue;
    const value=row[key];mark(section+'.'+index+'.'+key,value);
    const translated=localized(source,locale,path,value);
    if(key==='responsibilities')result.details=list(translated).join('\n');
    else if(key==='stack'||key==='integrations')result[key]=list(translated).join(', ');
    else result[key]=str(translated);
   }
   if(section==='projects'){
    const metric=str(obj(row.metrics).current_candidate_confirmed);mark(section+'.'+index+'.metrics.current_candidate_confirmed',metric);
    result.metric=str(localized(source,locale,section+'.'+ref+'.metric',metric));
   }
   return result;
  });
 }
 const raw={version:1,updated_at:updatedAt,country,...root};
 const base=draftFrom(raw,locale);
 const languages=cvLanguage(source,locale),grade=cvGrade(source,locale);
 if(languages)mark('languages.english',get(source,'languages.english'));
 if(grade){mark('education.average_self_reported_out_of_10',get(source,'education.average_self_reported_out_of_10'));mark('education.average_scale',get(source,'education.average_scale'));}
 return {...base,...root,groups,languages,grade,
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
export function sameCvContent(a:Draft,b:Draft){return cvKeys.every(key=>same(a[key],b[key]));}

// Only facts changed by the owner are written. Rows removed from the CV are
// omitted via reference lists, not erased from Knowledge. Unrelated metadata survives.
export function cvChanges(snapshot:ReturnType<typeof cvProfiles>,drafts:Record<Locale,Draft>):Obj{
 const before=snapshot.source,source=clone(before);
 const usage={...obj(source.cv_usage)};
 const touched=new Map<string,Value>();
 function edit(path:string,value:Value){
  if(touched.has(path)&&!same(touched.get(path),value))throw Error('conflict');
  touched.set(path,value);put(source,path,value);
 }
 for(const locale of locales){
  const old=snapshot.profile[locale],next=drafts[locale];
  const prefs={...obj(usage[locale])};
  const hidden=new Set(list(prefs.hidden));
  const visible=(path:string,value:string)=>{if(value.trim())hidden.delete(path);else hidden.add(path);};
  for(const [field,path] of Object.entries(scalars)){
   const key=field as keyof typeof scalars;
   if(old[key]===next[key])continue;
   visible(path,next[key]);
   if(next[key].trim())edit(path,next[key].trim());
  }
  if(next.languages!==old.languages){
   visible('languages.english',next.languages);
   if(next.languages.trim())edit('languages.english',next.languages.trim());
  }
  if(next.grade!==old.grade){
   visible('education.average_self_reported_out_of_10',next.grade);
   if(next.grade.trim()){
    const match=next.grade.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
    if(!match)throw Error('grade');
    const average=Number(match[1].replace(',','.')),scale=Number(match[2].replace(',','.'));
    if(!Number.isFinite(average)||!Number.isFinite(scale)||scale<=0||average>scale)throw Error('grade');
    edit('education.average_self_reported_out_of_10',average);edit('education.average_scale',scale);
   }
  }
  if(!same(old.groups,next.groups)){
   const skills=clone(obj(source.skills));
   const available=skillKeys.flatMap(key=>list(skills[key]).map(value=>({key,value})));
   const selection=next.groups.map((group,i)=>{
    const label=group.label.trim();
    const category=categories.find(c=>c[0]===label||c[1]===label)?.[2][0]||'additional_recorded_experience';
    const refs=group.items.map(str).filter(Boolean).map(value=>{
     const matched=available.find(r=>r.value.toLocaleLowerCase()===value.toLocaleLowerCase()||
      str(localized(before,locale,'skills.'+r.key+'.'+r.value,r.value)).toLocaleLowerCase()===value.toLocaleLowerCase());
     if(matched)return matched;
     const entry={key:category,value};
     skills[category]=[...list(skills[category]),value];available.push(entry);return entry;
    });
    return {label,refs:refs.filter((r,j)=>refs.findIndex(x=>x.key===r.key&&x.value===r.value)===j)};
   });
   source.skills=skills;
   prefs.skill_groups=selection as Value;
  }
  for(const section of sections){
   const key=draftKeys[section];
   if(same(old[key],next[key]))continue;
   const all:Row[]=rows(source[section]).map((row,i)=>({...row,cv_id:refFor(section,row,i)}));
   const originals=new Map((old[key] as DraftRecord[]).map(row=>[row.ref,row]));
   const order:string[]=[];
   for(const row of next[key] as DraftRecord[]){
    const identifying=section==='projects'?['name']:section==='education_history'?['course','institution']:['role','employer'];
    if(!identifying.some(field=>str(row[field])))continue;
    let ref=str(row.ref);
    let index=all.findIndex(x=>x.cv_id===ref);
    if(index<0){
     // Re-adding a previously omitted record links it rather than creating a duplicate.
     const identity=section==='projects'?['name']:section==='education_history'?['course','institution']:['role','employer','period'];
     index=all.findIndex(x=>identity.every(field=>str(x[field]).toLowerCase()===str(row[field]).toLowerCase()));
     if(index>=0)ref=str(all[index].cv_id);
    }
    const fresh=index<0;
    if(fresh){ref=crypto.randomUUID();index=all.length;all.push({cv_id:ref});}
    const prior=originals.get(row.ref);
    const record=all[index];
    for(const field of rowFields[section]){
     const form=field==='responsibilities'?'details':field;
     const value=str(row[form]);
     if(prior&&value===str(prior[form]))continue;
     if(!prior&&!fresh&&!value)continue;
     const nextValue:Value=field==='responsibilities'?split(value):(field==='stack'||field==='integrations')?value.split(',').map(str).filter(Boolean):value;
     const address=section+'.'+ref+'.'+field;
     visible(address,value);
     if(touched.has(address)&&!same(touched.get(address),nextValue))throw Error('conflict');
     touched.set(address,nextValue);record[field]=nextValue;
    }
    if(!order.includes(ref))order.push(ref);
   }
   source[section]=all;
   prefs.row_order={...obj(prefs.row_order),[section]:order};
  }
  if(hidden.size)prefs.hidden=[...hidden];else delete prefs.hidden;
  if(Object.keys(prefs).length)usage[locale]=prefs;else delete usage[locale];
 }
 if(Object.keys(usage).length)source.cv_usage=usage;
 return Object.fromEntries(Object.entries(source).filter(([key,value])=>!same(before[key],value)));
}
