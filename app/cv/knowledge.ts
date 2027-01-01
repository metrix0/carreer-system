import {draftFrom,type Draft,type Locale} from './draft';
import type {KnowledgeValue} from '../../lib/knowledge';

// Only factual/textual CV fields, never local photos or other presentation settings.
export const cvKeys=['name','headline','phone','email','portfolio','linkedin','github','summary',
  'languages','grade','groups','education','experience','projects'] as const;
export type CvKey=typeof cvKeys[number];
export type CvOverrides=Partial<Record<Locale,Partial<Pick<Draft,CvKey>>>>;
const locales=['en','pt'] as const;
const record=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const rowKeys={education:['course','institution','period'],experience:['role','employer','period','details'],projects:['name','description','url','details','stack']} as const;
const keysEqual=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

// Use strict allowlists at every level when reading owner-provided saved content.
export function readCvOverrides(value:unknown):CvOverrides {
  const result:CvOverrides={};
  for(const locale of locales){
    const raw=record(record(value)[locale]);
    const clean:Record<string,unknown>={};
    for(const key of cvKeys){
      const v=raw[key];
      if(key==='groups'){
        if(Array.isArray(v)&&v.every(g=>typeof record(g).label==='string'&&Array.isArray(record(g).items)&&
          (record(g).items as unknown[]).every(s=>typeof s==='string')))
          clean[key]=v.map(g=>({label:record(g).label,items:record(g).items}));
      }else if(key==='education'||key==='experience'||key==='projects'){
        if(Array.isArray(v)&&v.every(row=>rowKeys[key].every(k=>typeof record(row)[k]==='string')))
          clean[key]=v.map(row=>Object.fromEntries(rowKeys[key].map(k=>[k,record(row)[k]])));
      }else if(typeof v==='string')clean[key]=v;
    }
    if(Object.keys(clean).length)result[locale]=clean;
  }
  return result;
}

export function cvProfiles(raw:unknown){
  const base={en:draftFrom(raw,'en'),pt:draftFrom(raw,'pt')};
  // [] means no existing field; [{}] means it exists and is empty. Preserve CAS.
  const expected=record(raw).cv_override_expected;
  if(!Array.isArray(expected)||expected.length>1)throw Error('Invalid saved CV revision');
  const overrides=readCvOverrides(expected[0]);
  const profile={en:{...base.en,...overrides.en},pt:{...base.pt,...overrides.pt}};
  return {base,profile,expected};
}

// Keep only explicit differences from Knowledge (including intentionally empty fields).
export function cvOverrides(base:Record<Locale,Draft>,drafts:Record<Locale,Draft>):CvOverrides{
  const result:Record<string,unknown>={};
  for(const locale of locales){
    const values=Object.fromEntries(cvKeys.filter(key=>!keysEqual(base[locale][key],drafts[locale][key]))
      .map(key=>[key,drafts[locale][key]]));
    if(Object.keys(values).length)result[locale]=values;
  }
  return readCvOverrides(result);
}

export function sameCvContent(a:Draft,b:Draft){return cvKeys.every(key=>keysEqual(a[key],b[key]));}

// Knowledge is canonical. Mark inherited fields in place and show only additional
// CV wording/selection where it differs, instead of repeating whole records.
export const cvLinkedKeys=new Set(['candidate','contact','background','employment_history','projects','skills','education_history','education','languages']);
const normal=(v:unknown)=>typeof v==='string'?v.trim().replace(/\s+/g,' ').toLocaleLowerCase():v;
const equal=(a:unknown,b:unknown)=>keysEqual(normal(a),normal(b));
const meaningful=(v:unknown)=>v!==''&&v!==null&&v!==undefined&&(!Array.isArray(v)||v.length>0)&&
  (typeof v!=='object'||Array.isArray(v)||Object.keys(v as object).length>0);
const compact=(values:Record<string,KnowledgeValue>)=>Object.fromEntries(Object.entries(values).filter(([,v])=>meaningful(v)));
const records=(v:unknown)=>Array.isArray(v)?v.map(record):[];
const str=(value:unknown)=>typeof value==='string'?value:'';
const lines=(v:unknown)=>Array.isArray(v)?v.filter(x=>typeof x==='string').join('\n'):'';
const title=(v:unknown)=>String(normal(v)??'');

function pair(en:KnowledgeValue,pt:KnowledgeValue):KnowledgeValue{
  if(keysEqual(en,pt))return en;
  // Shared profile fields appear only once; distinct localized wording stays labeled.
  if(!Array.isArray(en)&&!Array.isArray(pt)&&en&&pt&&typeof en==='object'&&typeof pt==='object'){
    return compact(Object.fromEntries([...new Set([...Object.keys(en),...Object.keys(pt)])].map(key=>{
      const e=en[key],p=pt[key];
      return [key,keysEqual(e,p)?e:compact({en:e??null,'pt-BR':p??null})];
    })));
  }
  return compact({en,'pt-BR':pt});
}
function difference(value:string,canonical:unknown):string{return equal(value,canonical)?'':value;}
function rowDifference(row:Record<string,string>,mapping:Record<string,unknown>,identity:string):Record<string,KnowledgeValue>|null{
  const changed=compact(Object.fromEntries(Object.entries(mapping).map(([key,known])=>[key,difference(row[key]??'',known)])));
  if(!Object.keys(changed).length)return null;
  return {...(identity?{entry:identity}:{}),...changed};
}

export function cvKnowledgeSections(profile:Record<Locale,Draft>,knowledge:Record<string,KnowledgeValue>={}){
  const contact=record(knowledge.contact),background=record(knowledge.background);
  const jobs=records(knowledge.employment_history),projects=records(knowledge.projects),education=records(knowledge.education_history);
  const skills=record(knowledge.skills),languages=record(knowledge.languages),academic=record(knowledge.education);
  const locale=(select:(d:Draft)=>KnowledgeValue):KnowledgeValue=>pair(select(profile.en),select(profile.pt));
  const uniqueSkills=Object.values(skills).filter(Array.isArray).flat().filter((v):v is string=>typeof v==='string');
  const sections=[
    {group:'profile',key:'cv_profile',title:'CV profile & wording',value:locale(d=>compact({
      name:difference(d.name,knowledge.candidate),headline:d.headline,summary:difference(d.summary,background[d.locale==='en'?'en':'pt_br']),
      phone:difference(d.phone,contact.phone),email:difference(d.email,contact.recruitment_email),
      portfolio:difference(d.portfolio,contact.portfolio),linkedin:difference(d.linkedin,contact.linkedin),github:difference(d.github,contact.github),
    }))},
    {group:'experience',key:'cv_experience',title:'CV-specific work descriptions',value:locale(d=>d.experience.flatMap<KnowledgeValue>(row=>{
      const matching=jobs.filter(j=>title(j.employer)===title(row.employer)&&row.employer);
      const known=matching.length===1?matching[0]:undefined;
      return known?[rowDifference(row,{role:known.role,employer:known.employer,period:known.period,details:lines(known.responsibilities)},row.employer)].filter((v):v is NonNullable<typeof v>=>v!==null):[row];
    }))},
    {group:'experience',key:'cv_projects',title:'CV-specific project descriptions',value:locale(d=>d.projects.flatMap<KnowledgeValue>(row=>{
      const matching=projects.filter(p=>title(p.name)===title(row.name)&&row.name);
      const known=matching.length===1?matching[0]:undefined;
      const stack=Array.isArray(known?.stack)?known.stack.join(', '):'';
      return known?[rowDifference(row,{name:known.name,description:known.description,url:known.url??'',details:lines(known.responsibilities),stack},row.name)].filter((v):v is NonNullable<typeof v>=>v!==null):[row];
    }))},
    {group:'experience',key:'cv_skills',title:'Skills listed only in CV',value:locale(d=>d.groups.flatMap(g=>{
      const newSkills=g.items.filter(item=>!uniqueSkills.some(v=>equal(item,v)));
      return newSkills.length?[{category:g.label,skills:newSkills}]:[];
    }))},
    {group:'education',key:'cv_education',title:'CV-specific education & languages',value:locale(d=>{
      const list=d.education.flatMap<KnowledgeValue>(row=>{
        const matching=education.filter(e=>title(e.institution)===title(row.institution)&&row.institution&&title(e.period)===title(row.period));
        const known=matching.length===1?matching[0]:undefined;
        return known?[rowDifference(row,{course:known.course,institution:known.institution,period:known.period},row.institution)].filter((v):v is NonNullable<typeof v>=>v!==null):[row];
      });
      const grade=String(academic.average_self_reported_out_of_10??'');
      const gradeSame=grade&&d.grade.replace(',','.').match(/\d+(?:\.\d+)?/)?.[0]===grade;
      const englishSame=/\bfluente\b|\bfluent\b/i.test(str(languages.english))&&/^(Fluent English|Inglês fluente)$/i.test(d.languages);
      return compact({education:list,grade:gradeSame?'':d.grade,languages:englishSame?'':d.languages});
    })},
  ] as const;
  return sections.filter(s=>meaningful(s.value));
}
