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

// Read-only, categorized view of exactly the two CV editor drafts. Empty sections
// and skill groups do not become synthetic knowledge. Identical translations are collapsed.
export function cvKnowledgeSections(profile:Record<Locale,Draft>){
  const localize=(select:(d:Draft)=>KnowledgeValue):KnowledgeValue=>{
    const en=select(profile.en),pt=select(profile.pt);
    return keysEqual(en,pt)?en:{en,'pt-BR':pt};
  };
  const compact=(values:Record<string,KnowledgeValue>)=>Object.fromEntries(Object.entries(values).filter(([,v])=>
    v!==''&&v!==null&&(!Array.isArray(v)||v.length>0)));
  const skills=(d:Draft)=>d.groups.filter(g=>g.items.length).map(g=>({category:g.label,skills:g.items}));
  const education=(d:Draft)=>compact({education:d.education,grade:d.grade,languages:d.languages});
  return [
    {group:'profile',key:'cv_profile',title:'CV profile & summary',value:localize(d=>compact({name:d.name,headline:d.headline,summary:d.summary,phone:d.phone,email:d.email,portfolio:d.portfolio,linkedin:d.linkedin,github:d.github}))},
    {group:'experience',key:'cv_experience',title:'CV experience',value:localize(d=>d.experience)},
    {group:'experience',key:'cv_projects',title:'CV projects',value:localize(d=>d.projects)},
    {group:'experience',key:'cv_skills',title:'CV tech stack',value:localize(skills)},
    {group:'education',key:'cv_education',title:'CV education & languages',value:localize(education)},
    {group:'gather',key:'cv_qualifications',title:'CV qualification evidence',value:localize(d=>compact({education:d.education,languages:d.languages,tech_stack:skills(d)}))},
  ] as const;
}
