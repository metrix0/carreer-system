import {validHistoryDate} from './publication.mjs';
export type KnowledgeValue = string | number | boolean | null | KnowledgeValue[] | {[key:string]:KnowledgeValue};
export interface CandidateKnowledge {
 updated_at:string;
 knowledge:Record<string,KnowledgeValue>;
 identity:Record<string,KnowledgeValue>;
 identity_updated_at:string|null;
}
export function knowledgeLabel(key:string){const labels:Record<string,string>={cv_usage:'CV & website limits',start_date:'Start date',end_date:'End date',employment_history:'Employment history',education_history:'Education history',limits:'Maximum items',cv:'CV',website:'Website',show_grade:'Show academic grade on CV',eligibility:'Work location',availability:'Availability & contracts',search_criteria:'Roles & working conditions',background:'Professional summary',summary:'Summary',public_label:'Public availability label',experience_summary:'Experience summary range',start:'Start (zero-based)',count:'Maximum items',targets_gross_monthly:'Contract targets (gross per month)',clt_brl:'CLT',pj_brl:'PJ',international_usd:'International contractor',internship_brl:'Internship',undisclosed_salary:'Undisclosed pay',target_policy:'Target policy',minimum_brl_monthly:'Minimum monthly salary (BRL)',desired_brl_monthly:'Target monthly salary (BRL)',unknown_salary_blocks:'Exclude jobs without a stated salary','pt-BR':'Português',en:'Summary',cpf:'CPF',rg:'RG',application_writing:'Application answers',gmv:'GMV',average_self_reported_out_of_10:'Academic average',english_self_assessment:'English self-assessment'};
 return Object.hasOwn(labels,key)?labels[key]:key.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());}

// Retired source copies and metadata are not candidate knowledge.
const retiredKeys=new Set(['source_documents','document_title','schema_version','updated_on','gather_prerequisites','cv_overrides']);
export const isRetiredKnowledgeKey=(key:string)=>retiredKeys.has(key);
const retiredNestedKeys=new Set(['evidence','source_evidence','precedence','sha256','retrieved_on','historical_public_cv','historical_local_cv_ref','qualification_as_listed','graduation_timing_confirmed_on','prior_contract_terms','documented_contract_start','documented_contract_end']);
function containsRetiredMetadata(value:KnowledgeValue):boolean{
  if(Array.isArray(value))return value.some(containsRetiredMetadata);
  if(value&&typeof value==='object')return Object.entries(value).some(([k,v])=>isRetiredKnowledgeKey(k)||retiredNestedKeys.has(k)||containsRetiredMetadata(v));
  return false;
}
const groups = {
  gather:['eligibility','availability','compensation','search_criteria'],
  profile:['candidate','contact','location','background','compensation'],
  experience:['experience','employment_history','skills','projects'],
  education:['education','education_history','languages'],
  answers:['application_writing','declarations'],
  publication:['cv_usage'],identity:[]
};
export type Group=keyof typeof groups;
export type KnowledgeSection={group:Group;key:string;title:string;value:KnowledgeValue;source?:'cv'};
const payKeys=['targets_gross_monthly','undisclosed_salary','target_policy','minimum_brl_monthly','desired_brl_monthly'];
export function formatSalaryRange(key:string,value:KnowledgeValue):string|null {
  const currency=key==='international_usd'?'US$': ['clt_brl','pj_brl','internship_brl'].includes(key)?'R$':null;
  if(!currency||!Array.isArray(value)||value.length!==2||!value.every(n=>typeof n==='number'&&Number.isFinite(n)))return null;
  return currency+' '+value.map(n=>Number(n).toLocaleString('en-US')).join('–');
}
export function isRecord(value: KnowledgeValue):value is Record<string,KnowledgeValue>{
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}

export type HistorySection='employment_history'|'education_history';
export const historySections=['employment_history','education_history'] as const;
export function historyFieldEntries(value:Record<string,KnowledgeValue>,section:HistorySection){
  const order=section==='employment_history'?['employer','role','start_date','end_date','responsibilities','description','highlights','metrics','implementation_details','stack','integrations','url','engagement_type']:['course','institution','start_date','end_date','status','institution_full_name','qualification_as_listed'];
  const rank=(key:string)=>order.includes(key)?order.indexOf(key):order.length;
  return Object.entries(value).sort(([a],[b])=>rank(a)-rank(b));
}
export function newHistoryRecord(section:HistorySection):Record<string,KnowledgeValue>{
 return section==='employment_history'?{employer:'',role:'',start_date:'',end_date:'',responsibilities:[]}:{course:'',institution:'',start_date:'',end_date:''};
}
function validateHistory(value:KnowledgeValue):KnowledgeValue {
 if(!Array.isArray(value)||!value.every(isRecord))throw Error('Use a list of records.');
 return value.map(row=>{
  // Legacy display strings are not a second date source.
  if(Object.hasOwn(row,'period')||Object.hasOwn(row,'documented_contract_start')||Object.hasOwn(row,'documented_contract_end'))throw Error('Use Start date and End date, not Period or contract dates.');
  if(!validHistoryDate(row.start_date))throw Error('Enter a Start date as YYYY, YYYY-MM or YYYY-MM-DD.');
  const end=row.end_date;
  if(end!==undefined&&end!==null&&end!==''){
   if(!validHistoryDate(end))throw Error('Enter an End date as YYYY, YYYY-MM or YYYY-MM-DD.');
   const start=String(row.start_date),finish=String(end),precision=Math.min(start.length,finish.length);
   if(finish.slice(0,precision)<start.slice(0,precision))throw Error('End date cannot be before Start date.');
  }
  const clean={...row};
  if(end===undefined||end===null||end==='')delete clean.end_date;
  return clean;
 });
}

export function sectionsFor(data:CandidateKnowledge,group:Group):KnowledgeSection[]{
  const doc=group==='identity'?data.identity:data.knowledge;
  const known=Object.values(groups).flat();
  const keys=group==='identity'?Object.keys(doc):group==='profile'?[...groups.profile,...Object.keys(doc).filter(key=>!known.includes(key)&&!isRetiredKnowledgeKey(key))]:groups[group];
  const sections:KnowledgeSection[]=[];
  for(const key of keys){
    if(!Object.hasOwn(doc,key))continue;
    let value:KnowledgeValue=doc[key];
    if(group==='experience'&&key==='projects'&&Array.isArray(value)&&value.length===0)continue;
    let title=knowledgeLabel(key);
    if(key==='cv_usage'&&isRecord(value))value={limits:value.limits??{},show_grade:value.show_grade??false};
    if(key==='background'&&group==='profile'&&isRecord(value)&&Object.keys(value).length===1&&typeof value.en==='string')value=value.en;
    if(key==='compensation'&&group!=='identity'){
      const gather=group==='gather';
      if(isRecord(value)){
        const pay=value;
        value=gather?Object.fromEntries(payKeys.filter(k=>Object.hasOwn(pay,k)).map(k=>[k,pay[k]])):
          Object.fromEntries(Object.entries(pay).filter(([k])=>!payKeys.includes(k)));
        if(!Object.keys(value).length)continue;
      }else if(gather)continue;
      title=gather?'Salary targets':'Current compensation';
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
  if(!identity&&(isRetiredKnowledgeKey(key)||retiredNestedKeys.has(key)||containsRetiredMetadata(value)))throw Error('Archived documents and metadata do not belong in Knowledge');
  const doc=identity?data.identity:data.knowledge;
  const original=doc[key];
  let next=value;
  if(!identity&&(key==='employment_history'||key==='education_history'))next=validateHistory(value);
  if(!identity&&key==='cv_usage'&&isRecord(original)&&isRecord(value)){
    const limits=value.limits;
    const valid=(v:KnowledgeValue):boolean=>isRecord(v)?Object.values(v).every(valid):typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1000;
    if(!isRecord(limits)||!valid(limits)||typeof value.show_grade!=='boolean')throw Error('Invalid publication limits');
    next={...original,...value};
  }
  const stringList=(v:KnowledgeValue):boolean=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&x.trim().length>0);
  const cap=(v:KnowledgeValue):boolean=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1000;
  if(!identity&&key==='background'&&(
    (isRecord(original)&&(Object.hasOwn(original,'summary')||Object.hasOwn(original,'headline')))||
    (isRecord(value)&&(Object.hasOwn(value,'summary')||Object.hasOwn(value,'headline'))))){
    if(!isRecord(value)||!stringList(value.summary)||!stringList(value.headline))throw Error('Summary and headline must contain ordered text entries');
  }
  if(!identity&&key==='skills'&&(Array.isArray(original)||Array.isArray(value))){
    if(!Array.isArray(value)||!value.every(row=>isRecord(row)&&typeof row.label==='string'&&row.label.trim()&&stringList(row.items)&&isRecord(row.limits)&&cap(row.limits.cv)&&cap(row.limits.website)))throw Error('Each skill category needs a label, ordered items, and CV/website limits');
  }
  if(!identity&&(key==='employment_history'||key==='projects')){
    if(!Array.isArray(value)||!value.every(row=>isRecord(row)&&['responsibilities','stack','integrations'].every(field=>!Object.hasOwn(row,field)||stringList(row[field]))))throw Error('Responsibilities, technologies and integrations must be ordered text entries');
  }
  // Legacy single-value records remain editable until the one-time migration runs.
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


