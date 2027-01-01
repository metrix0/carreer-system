export type KnowledgeValue = string | number | boolean | null | KnowledgeValue[] | {[key:string]:KnowledgeValue};
export interface CandidateKnowledge {
 updated_at:string;
 knowledge:Record<string,KnowledgeValue>;
 identity:Record<string,KnowledgeValue>;
 identity_updated_at:string|null;
}
export function knowledgeLabel(key:string){const labels:Record<string,string>={gather_prerequisites:'Additional search rules',minimum_brl_monthly:'Minimum monthly salary (BRL)',desired_brl_monthly:'Target monthly salary (BRL)',unknown_salary_blocks:'Exclude jobs without a stated salary','pt-BR':'Português',en:'English',cpf:'CPF',rg:'RG',application_writing:'Application answers',document_title:'Document title'};
 return Object.hasOwn(labels,key)?labels[key]:key.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());}

const groups = {
  gather:['eligibility','availability','compensation','gather_prerequisites','search_criteria'],
  profile:['candidate','contact','location','languages','background','compensation'],
  experience:['experience','employment_history','skills','projects'],
  education:['education','education_history'],
  answers:['application_writing','declarations'],
  documents:['source_documents','document_title','schema_version','updated_on'],
  other:['cv_overrides'],identity:[]
};
export type Group=keyof typeof groups;
export type KnowledgeSection={group:Group;key:string;title:string;value:KnowledgeValue;source?:'cv'};
const payKeys=['minimum_brl_monthly','desired_brl_monthly'];
export function isRecord(value: KnowledgeValue):value is Record<string,KnowledgeValue>{
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}

export function sectionsFor(data:CandidateKnowledge,group:Group):KnowledgeSection[]{
  const doc=group==='identity'?data.identity:data.knowledge;
  const known=Object.values(groups).flat();
  const keys=group==='identity'?Object.keys(doc):group==='other'?Object.keys(doc).filter(key=>!known.includes(key)):groups[group].filter(key=>key!=='cv_overrides');
  const sections:KnowledgeSection[]=[];
  for(const key of keys){
    if(!Object.hasOwn(doc,key)&&key!=='gather_prerequisites')continue;
    let value:KnowledgeValue=Object.hasOwn(doc,key)?doc[key]:{};
    let title=knowledgeLabel(key);
    if(key==='compensation'&&group!=='identity'){
      const gather=group==='gather';
      if(isRecord(value)){
        value=Object.fromEntries(Object.entries(value).filter(([k])=>payKeys.includes(k)===gather));
        if(!Object.keys(value).length)continue;
      }else if(gather)continue;
      title=gather?'Salary requirements':'Pay history & estimates';
    }
    sections.push({key,group,title,value});
  }
  return sections;
}

// Compensation is shown in two places. Keep the other half intact on either edit.
export function fieldChange(data:CandidateKnowledge,section:KnowledgeSection){
  if(section.source==='cv')throw Error('Edit CV entries in the CV editor');
  const {group,key,value}=section;
  const identity=group==='identity';
  const doc=identity?data.identity:data.knowledge;
  const original=doc[key];
  let next=value;
  if(!identity&&key==='compensation'&&isRecord(original)&&isRecord(value)){
    const hidden=Object.entries(original).filter(([k])=>payKeys.includes(k)!==(group==='gather'));
    next={...value,...Object.fromEntries(hidden)};
  }
  return {p_identity:identity,p_key:key,p_expected:Object.hasOwn(doc,key)?[original]:[],p_replacement:[next]};
}

export function matchesSection(section:KnowledgeSection,query:string){
  return (section.title+' '+JSON.stringify(section.value)).replaceAll('_',' ').toLowerCase()
    .includes(query.trim().toLowerCase().replaceAll('_',' '));
}
