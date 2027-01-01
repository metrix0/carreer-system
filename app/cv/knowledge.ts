import {draftFrom,type Draft,type Locale} from './draft';
import type {KnowledgeValue} from '../../lib/knowledge';

type Doc=Record<string,KnowledgeValue>;
const record=(v:unknown):Doc=>v&&typeof v==='object'&&!Array.isArray(v)?v as Doc:{};
const rows=(v:unknown)=>Array.isArray(v)?v.map(record):[];
const str=(v:unknown)=>typeof v==='string'?v:'';
const list=(v:unknown)=>Array.isArray(v)?v.filter((s):s is string=>typeof s==='string'):[];
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const localeKey=(locale:Locale)=>locale==='en'?'en':'pt_br';
const localized=(v:unknown,locale:Locale)=>typeof v==='string'?v:str(record(v)[localeKey(locale)]??record(v).en??record(v).pt_br);
const translated=(row:Doc,key:string,locale:Locale)=>locale==='en'?(row[key+'_en']??row[key]):row[key];
const groups=[
  ['frontend','Frontend','Frontend'],['backend','Backend','Backend'],['databases','Databases','Bancos de dados'],
  ['programming_languages','Programming','Programação'],['tools_and_infrastructure','DevOps & tools','DevOps e ferramentas'],
  ['integrations','Integrations','Integrações'],['ai_and_llms','AI & LLMs','IA e LLMs'],
] as const;
const skillsFor=(skills:Doc,locale:Locale):Draft['groups']=>{
  const labels=record(skills.category_labels);
  const defaults=groups.map(g=>g[0] as string);
  const custom=list(skills.category_order).filter(k=>!defaults.includes(k)&&Array.isArray(skills[k]));
  return [...new Set([...list(skills.category_order),...defaults,...custom])]
    .filter(k=>[...defaults,...custom].includes(k)&&Array.isArray(skills[k])&&!list(skills.category_hidden).includes(k))
    .map(key=>({knowledgeKey:key,label:localized(labels[key],locale)||groups.find(g=>g[0]===key)?.[locale==='en'?1:2]||key,
      items:list(skills[key])}));
};
const cvKeys=['name','headline','phone','email','portfolio','linkedin','github','summary','languages','grade','groups','education','experience','projects'] as const;
export function sameCvContent(a:Draft,b:Draft){return cvKeys.every(key=>equal(a[key],b[key]));}

function fromKnowledge(k:Doc,stamp:string,locale:Locale):Draft{
  const contact=record(k.contact),location=record(k.location),education=record(k.education),languages=record(k.languages);
  const visible=(key:string)=>rows(k[key]).map((row,knowledgeId):Doc&{knowledgeId:number}=>({...row,knowledgeId})).filter(r=>r.include_in_cv!==false);
  const schools=visible('education_history'),jobs=visible('employment_history'),projects=visible('projects');
  const period=(v:unknown)=>locale==='en'?str(v).replace(/atual$/i,'present'):str(v);
  const draft:Draft=draftFrom({version:1,updated_at:stamp,name:k.candidate,headline:localized(k.headline,locale),
    summary:localized(k.background,locale),phone:contact.phone,email:contact.recruitment_email,portfolio:contact.portfolio,
    linkedin:contact.linkedin,github:contact.github,country:location.country,average:String(education.average_self_reported_out_of_10??'')},locale);
  const english=str(languages.english);
  return {...draft,groups:skillsFor(record(k.skills),locale),
    languages:/^fluente\b|^fluent\b/i.test(english)?(locale==='en'?'Fluent English':'Inglês fluente'):english,
    education:schools.map(r=>({knowledgeId:r.knowledgeId,course:str(translated(r,'course',locale)),institution:str(r.institution),period:period(r.period)})),
    experience:jobs.map(r=>({knowledgeId:r.knowledgeId,role:str(translated(r,'role',locale)),employer:str(r.employer),period:period(r.period),
      details:list(translated(r,'responsibilities',locale)).join('\n')})),
    projects:projects.map(r=>({knowledgeId:r.knowledgeId,name:str(r.name),description:str(translated(r,'description',locale)),url:str(r.url),
      details:list(translated(r,'responsibilities',locale)).join('\n'),stack:list(r.stack).join(', '),...(str(record(r.metrics).current_candidate_confirmed)?{metric:str(record(r.metrics).current_candidate_confirmed)}:{})}))};
}
export function cvProfiles(raw:unknown){
  const response=record(raw),knowledge=record(response.knowledge),expected=str(response.revision),stamp=str(response.updated_at);
  if(!expected||!Number.isFinite(Date.parse(stamp)))throw Error('Invalid Knowledge revision');
  return {knowledge,expected,profile:{en:fromKnowledge(knowledge,stamp,'en'),pt:fromKnowledge(knowledge,stamp,'pt')}};
}

const mappings={
  education:{key:'education_history',fields:{course:'course',institution:'institution',period:'period'}},
  experience:{key:'employment_history',fields:{role:'role',employer:'employer',period:'period',details:'responsibilities'}},
  projects:{key:'projects',fields:{name:'name',description:'description',url:'url',details:'responsibilities',stack:'stack'}}
} as const;
type RowKey=keyof typeof mappings;
const translatedFields=new Set(['course','role','description','responsibilities']);
const split=(v:string,separator:RegExp)=>v.split(separator).map(s=>s.trim()).filter(Boolean);
function updateRows(k:Doc,key:RowKey,before:Draft,after:Draft,locale:Locale):KnowledgeValue{
  const {key:storage,fields}=mappings[key];
  const original=rows(k[storage]);
  const seen=new Set<number>();
  const next=after[key].map(row=>{
    const id=row.knowledgeId;
    if(id!==undefined&&(!original[id]||seen.has(id)))throw Error('Invalid Knowledge row');
    if(id!==undefined)seen.add(id);
    const old=before[key].find(r=>r.knowledgeId===id&&id!==undefined);
    const result={...(id===undefined?{}:original[id])};
    for(const [field,target] of Object.entries(fields)){
      const v=str((row as unknown as Doc)[field]);
      if(old&&v===(old as unknown as Doc)[field])continue;
      const value=field==='details'?split(v,/\n/):field==='stack'?split(v,/,/):field==='period'?v.replace(/present$/i,'atual'):v;
      // Shared facts are saved once. Only genuinely language-specific wording is translated.
      const localizedKey=locale==='en'&&translatedFields.has(target)?target+'_en':target;
      if(id===undefined&&localizedKey!==target)result[target]=value;
      result[localizedKey]=value;
    }
    if(key==='projects'&&'metric' in row&&row.metric!==((old as Draft['projects'][number]|undefined)?.metric))result.metrics={...record(result.metrics),current_candidate_confirmed:row.metric??''};
    return result;
  });
  // Removing a CV row hides it from the CV; it never deletes the candidate's evidence.
  original.forEach((row,i)=>{if(!seen.has(i))next.push({...row,include_in_cv:false});});
  return next;
}
function updateSkills(k:Doc,before:Draft,after:Draft,locale:Locale){
  const skills={...record(k.skills)},labels={...record(skills.category_labels)};
  const order:string[]=[];
  for(const group of after.groups){
    const key=group.knowledgeKey||('custom_'+group.label.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_'));
    if(!group.label.trim()||order.includes(key)||(!group.knowledgeKey&&Object.hasOwn(skills,key)))throw Error('Choose a unique skill category name');
    order.push(key);
    const former=before.groups.find(g=>g.knowledgeKey===key);
    if(!former||!equal(group.items,former.items))skills[key]=[...new Set(group.items.map(s=>s.trim()).filter(Boolean))];
    if(!former||group.label!==former.label)labels[key]={...record(labels[key]),[localeKey(locale)]:group.label};
  }
  skills.category_hidden=[...new Set([...list(skills.category_hidden),...before.groups.flatMap(g=>g.knowledgeKey&&!order.includes(g.knowledgeKey)?[g.knowledgeKey]:[])])];
  skills.category_labels=labels;
  skills.category_order=order;
  return skills;
}

export function cvChanges(snapshot:ReturnType<typeof cvProfiles>,drafts:Record<Locale,Draft>):Doc{
  const {knowledge:k,profile}=snapshot;
  const patch:Doc={};
  const changed=(l:Locale,key:typeof cvKeys[number])=>!equal(drafts[l][key],profile[l][key]);
  const shared=(key:typeof cvKeys[number])=>{
    const en=changed('en',key),pt=changed('pt',key);
    if(en&&pt&&!equal(drafts.en[key],drafts.pt[key]))throw Error('conflicting-languages');
    return en?'en':pt?'pt':null;
  };
  const name=shared('name');if(name)patch.candidate=drafts[name].name;
  for(const [field,storage] of [['headline','headline'],['summary','background']] as const){
    const value={...record(k[storage])};
    for(const l of ['en','pt'] as const)if(changed(l,field))value[localeKey(l)]=drafts[l][field];
    if(changed('en',field)||changed('pt',field))patch[storage]=value;
  }
  const contact={...record(k.contact)};
  for(const [field,storage] of [['phone','phone'],['email','recruitment_email'],['portfolio','portfolio'],['linkedin','linkedin'],['github','github']] as const){
    const l=shared(field);if(l)contact[storage]=drafts[l][field];
  }
  if(!equal(contact,record(k.contact)))patch.contact=contact;
  const grade=shared('grade');
  if(grade){
    const text=drafts[grade].grade.trim(),match=text.match(/^(?:(?:Average|Média):\s*)?(\d+(?:[.,]\d+)?)(?:\s*\/\s*10)?$/i);
    const number=match?Number(match[1].replace(',','.')):null;
    if(text&&(number===null||number<0||number>10))throw Error('invalid-grade');
    patch.education={...record(k.education),average_self_reported_out_of_10:number};
  }
  const language=shared('languages');
  if(language){
    const label=drafts[language].languages.trim();
    patch.languages={...record(k.languages),english:/^(fluent english|inglês fluente|fluent|fluente)$/i.test(label)?'Fluente':label};
  }
  for(const key of Object.keys(mappings) as RowKey[]){
    const locale=shared(key);
    if(locale)patch[mappings[key].key]=updateRows(k,key,profile[locale],drafts[locale],locale);
  }
  const skills=shared('groups');if(skills)patch.skills=updateSkills(k,profile[skills],drafts[skills],skills);
  return patch;
}
