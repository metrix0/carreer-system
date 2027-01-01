export type KnowledgeValue = string | number | boolean | null | KnowledgeValue[] | {[key:string]:KnowledgeValue};
export interface CandidateKnowledge {
 updated_at:string;
 knowledge:Record<string,KnowledgeValue>;
 identity:Record<string,KnowledgeValue>;
 identity_updated_at:string|null;
}
export function knowledgeLabel(key:string){const labels:Record<string,string>={gather_prerequisites:'Legacy search notes',search_criteria:'Roles & work conditions',eligibility:'Work location & eligibility',availability:'Availability & contracts',targets_gross_monthly:'Gross monthly targets',target_policy:'How to interpret targets',undisclosed_salary:'Jobs with undisclosed salary',internship_brl:'Internship (BRL)',clt_brl:'CLT (BRL)',pj_brl:'PJ (BRL)',international_usd:'International contractor (USD)',education:'Graduation & academic results',education_history:'Education history',employment_history:'Employment history',experience:'Additional experience & qualifications',candidate:'Name',headline:'Headline',background:'Professional summary',pt_br:'Português',role_en:'Role (English)',responsibilities_en:'Responsibilities (English)',description_en:'Description (English)',course_en:'Course (English)',include_in_cv:'Include in CV',application_writing:'Application guidance',source_documents:'CV source documents',knowledge_ref:'Canonical evidence',institution_full_name:'Official institution name',minimum_brl_monthly:'Minimum monthly salary (BRL)',desired_brl_monthly:'Target monthly salary (BRL)',unknown_salary_blocks:'Exclude jobs without a stated salary','pt-BR':'Português',en:'English',cpf:'CPF',rg:'RG',document_title:'Document title'};
 return Object.hasOwn(labels,key)?labels[key]:key.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());}

const cvLinkedKeys=new Set(['candidate','contact','location','headline','background','employment_history','projects','skills','education_history','education','languages']);
const groups = {
  gather:['search_criteria','eligibility','availability','compensation','gather_prerequisites'],
  profile:['candidate','contact','location','headline','background','compensation'],
  experience:['employment_history','projects','skills','experience'],
  education:['education_history','education','languages'],
  answers:['application_writing','declarations'],
  documents:['source_documents','document_title','schema_version','updated_on'],
  other:['cv_overrides'],identity:[]
};
export type Group=keyof typeof groups;
export type KnowledgeSection={group:Group;key:string;title:string;value:KnowledgeValue;cvLinked?:boolean};
const payKeys=['targets_gross_monthly','undisclosed_salary','target_policy','minimum_brl_monthly','desired_brl_monthly'];
export function formatSalaryRange(key:string,value:KnowledgeValue):string|null {
  const currency=key==='international_usd'?'US$': ['clt_brl','pj_brl','internship_brl'].includes(key)?'R$':null;
  if(!currency||!Array.isArray(value)||value.length!==2||!value.every(n=>typeof n==='number'&&Number.isFinite(n)))return null;
  return currency+' '+value.map(n=>Number(n).toLocaleString('en-US')).join('–');
}
export function isRecord(value: KnowledgeValue):value is Record<string,KnowledgeValue>{
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}

export function sectionsFor(data:CandidateKnowledge,group:Group):KnowledgeSection[]{
  const doc=group==='identity'?data.identity:data.knowledge;
  const known=Object.values(groups).flat();
  const keys=group==='identity'?Object.keys(doc):group==='other'?Object.keys(doc).filter(key=>!known.includes(key)):groups[group].filter(key=>key!=='cv_overrides');
  const sections:KnowledgeSection[]=[];
  for(const key of keys){
    if(!Object.hasOwn(doc,key))continue;
    let value:KnowledgeValue=Object.hasOwn(doc,key)?doc[key]:{};
    if(key==='gather_prerequisites'&&isRecord(value)&&!Object.keys(value).length)continue;
    let title=knowledgeLabel(key);
    if(key==='background'&&group==='profile'&&isRecord(value)&&Object.keys(value).length===1&&typeof value.en==='string')value=value.en;
    if(key==='compensation'&&group!=='identity'){
      const gather=group==='gather';
      if(isRecord(value)){
        const pay=value;
        value=gather?Object.fromEntries(payKeys.filter(k=>Object.hasOwn(pay,k)).map(k=>[k,pay[k]])):
          Object.fromEntries(Object.entries(pay).filter(([k])=>!payKeys.includes(k)));
        if(!Object.keys(value).length)continue;
      }else if(gather)continue;
      title=gather?'Salary targets':'Pay history & benefits';
    }
    sections.push({key,group,title,value,cvLinked:group!=='identity'&&cvLinkedKeys.has(key)});
  }
  return sections;
}

// Compensation is shown in two places. Keep the other half intact on either edit.
export function fieldChange(data:CandidateKnowledge,section:KnowledgeSection){
  const {group,key,value}=section;
  const identity=group==='identity';
  const doc=identity?data.identity:data.knowledge;
  const original=doc[key];
  let next=value;
  // The single summary is displayed flat but retains its canonical source path.
  if(!identity&&key==='background'&&isRecord(original)&&typeof value==='string')next={...original,en:value};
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
