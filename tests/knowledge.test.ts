import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {fieldChange,sectionsFor,matchesSection,knowledgeLabel,formatSalaryRange,type CandidateKnowledge,type KnowledgeValue} from '../lib/knowledge';
import KnowledgeField from '../components/knowledge-value';
test('knowledge renders new fields, nested arrays and explicit false, zero and missing values',()=>{
 const html=renderToStaticMarkup(React.createElement(KnowledgeField,{value:{future_field:'Visible future data',nested:[{answer:false,score:0,missing:null}],text:'first\\nsecond',link:'javascript:alert(1)'}}));
 for(const text of ['Future field','Visible future data','No','0','Not provided','first<br>\nsecond'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('href="javascript:'));
});

test('knowledge displays Markdown without activating HTML or unsafe links',()=>{
 const html=renderToStaticMarkup(React.createElement(KnowledgeField,{value:'**Impact** *emphasis*\n\n- [Website](https://example.org)\n- `code`\n\n<img src=x onerror=alert(1)>\n[Unsafe](javascript:alert(1))'}));
 assert.match(html,/<strong>Impact<\/strong> <em>emphasis<\/em>/);
 assert.match(html,/<ul>/);
 assert.match(html,/<a href="https:\/\/example.org" target="_blank" rel="noreferrer">Website<\/a>/);
 assert.match(html,/<code>code<\/code>/);
 assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));
});

const data:CandidateKnowledge={
  knowledge:{eligibility:{remote:true},availability:{contracts:['Example']},compensation:{minimum_brl_monthly:20,desired_brl_monthly:30,current_pay:5},custom:null},
  identity:{custom:'Private'},updated_at:'2026-01-01',identity_updated_at:null
};
test('Gather isolates salary requirements from pay history, preserving both on writes',()=>{
  const pay=sectionsFor(data,'gather').find(s=>s.key==='compensation')!;
  assert.deepEqual(pay.value,{minimum_brl_monthly:20,desired_brl_monthly:30});
  const history=sectionsFor(data,'profile')[0];
  assert.deepEqual(history.value,{current_pay:5});
  assert.deepEqual(fieldChange(data,{...history,value:{current_pay:0}}).p_replacement,[{minimum_brl_monthly:20,desired_brl_monthly:30,current_pay:0}]);
  assert.deepEqual(fieldChange(data,pay).p_replacement,[data.knowledge.compensation]);
  assert.ok(matchesSection(pay,'minimum brl'));
});
test('adding a preference, custom knowledge and private identity use distinct fields',()=>{
  assert.ok(!sectionsFor(data,'gather').some(s=>s.key==='gather_prerequisites'));
  const rules={key:'search_criteria',group:'gather' as const,title:'Roles & working conditions',value:{languages:['English']}};
  assert.deepEqual(fieldChange(data,rules),{
    p_identity:false,p_key:'search_criteria',p_expected:[],p_replacement:[{languages:['English']}]
  });
  const custom=sectionsFor(data,'profile').find(s=>s.key==='custom')!;
  assert.deepEqual(fieldChange(data,custom).p_expected,[null]);
  const identity=fieldChange(data,sectionsFor(data,'identity')[0]);
  assert.equal(identity.p_identity,true);
  assert.deepEqual(identity.p_expected,['Private']);
  assert.equal(knowledgeLabel('constructor'),'Constructor');
});

test('contract salary targets display in Job preferences, not pay history, with currencies',()=>{
 const targets={clt_brl:[5000,7000],pj_brl:[6500,9000],international_usd:[1500,2500],internship_brl:[2500,4000]};
 const modern:CandidateKnowledge={...data,knowledge:{...data.knowledge,background:{en:'Software engineer'},compensation:{targets_gross_monthly:targets,undisclosed_salary:'Lower priority',target_policy:'No hard minimum',current_pay:5}}};
 const salary=sectionsFor(modern,'gather').find(s=>s.key==='compensation')!;
 assert.deepEqual(salary.value,{targets_gross_monthly:targets,undisclosed_salary:'Lower priority',target_policy:'No hard minimum'});
 const history=sectionsFor(modern,'profile').find(s=>s.key==='compensation')!;
 assert.deepEqual(history.value,{current_pay:5});
 assert.deepEqual(fieldChange(modern,salary).p_replacement,[modern.knowledge.compensation]);
 assert.equal(formatSalaryRange('international_usd',[1500,2500]),'US$ 1,500–2,500');
 assert.equal(formatSalaryRange('clt_brl',[5000,7000]),'R$ 5,000–7,000');
 assert.equal(formatSalaryRange('clt_brl',['invalid',7000]),null);
 const html=renderToStaticMarkup(React.createElement(KnowledgeField,{value:salary.value}));
 assert.ok(html.includes('US$ 1,500–2,500'));assert.ok(html.includes('R$ 5,000–7,000'));
 const summary=sectionsFor(modern,'profile').find(s=>s.key==='background')!;
 assert.equal(summary.value,'Software engineer');
 assert.deepEqual(fieldChange(modern,{...summary,value:'New summary'}).p_replacement,[{en:'New summary'}]);
});

test('new salary bands and undisclosed salary policy appear only in Job preferences',()=>{
  const current:CandidateKnowledge={...data,knowledge:{compensation:{targets_gross_monthly:{clt_brl:[5000,7000]},target_policy:'Preferences',undisclosed_salary:'Allowed',current_pay:10},languages:{english:'Fluent'}}};
  const pay=sectionsFor(current,'gather').find(s=>s.key==='compensation')!;
  const historical=sectionsFor(current,'profile').find(s=>s.key==='compensation')!;
  assert.deepEqual(pay.value,{targets_gross_monthly:{clt_brl:[5000,7000]},target_policy:'Preferences',undisclosed_salary:'Allowed'});
  assert.deepEqual(historical.value,{current_pay:10});
  assert.equal(sectionsFor(current,'profile').some(s=>s.key==='languages'),false);
  assert.equal(sectionsFor(current,'education').some(s=>s.key==='languages'),true);
  assert.deepEqual(fieldChange(current,{...pay,value:{targets_gross_monthly:{clt_brl:[6000,8000]},target_policy:'Preferences',undisclosed_salary:'Allowed'}}).p_replacement,[{targets_gross_monthly:{clt_brl:[6000,8000]},target_policy:'Preferences',undisclosed_salary:'Allowed',current_pay:10}]);
});


test('history writes accept canonical partial dates, reject legacy or impossible dates, and omit blank end dates',()=>{
 const section={key:'employment_history',group:'experience' as const,title:'Employment history',value:[{employer:'Example',role:'Engineer',start_date:'2026-05-18',end_date:''}]};
 assert.deepEqual(fieldChange(data,section).p_replacement,[[{employer:'Example',role:'Engineer',start_date:'2026-05-18'}]]);
 for(const row of [{start_date:'2026-02-30'},{start_date:'2026-13'},{start_date:'2026',end_date:'2025'},{start_date:'2026',period:'2026–Present'},{start_date:'2026',documented_contract_end:'2027'}]){
  assert.throws(()=>fieldChange(data,{...section,value:[row as unknown as Record<string,KnowledgeValue>]}));
 }
 assert.deepEqual(fieldChange(data,{...section,value:[{start_date:'2023',end_date:'2025-01'}]}).p_replacement,[[{start_date:'2023',end_date:'2025-01'}]]);
 const html=renderToStaticMarkup(React.createElement(KnowledgeField,{path:'employment_history',value:section.value}));
 assert.match(html,/Start date/);assert.ok(html.indexOf('Role')<html.indexOf('Start date'));
});


test('retired metadata is not a Knowledge category and cannot be entered again',()=>{
 const old:CandidateKnowledge={...data,knowledge:{...data.knowledge,source_documents:{cv:{text:'Old CV'}},document_title:'Candidate Knowledge',schema_version:2,updated_on:'2027-01-01',gather_prerequisites:'Obsolete',cv_overrides:{}}};
 assert.deepEqual(sectionsFor(old,'profile').map(s=>s.key),['compensation','custom']);
 assert.throws(()=>fieldChange(old,{group:'experience',key:'employment_history',title:'Employment',value:[{start_date:'2026',evidence:'Old CV'}]}));
 for (const key of ['source_documents','document_title','schema_version','updated_on','gather_prerequisites','cv_overrides'])assert.throws(()=>fieldChange(old,{group:'profile',key,title:key,value:'obsolete'}));
});

test('editing structured Knowledge cannot silently replace lists with flattened values',()=>{
 const modern:CandidateKnowledge={...data,knowledge:{background:{headline:['Engineer','AI'],summary:['One','Two']},skills:[{label:'Tools',items:['A, B'],limits:{cv:1,website:1}}],projects:[{name:'Example',stack:['One','Two']}]}};
 const background=sectionsFor(modern,'profile').find(s=>s.key==='background')!;
 const skills=sectionsFor(modern,'experience').find(s=>s.key==='skills')!;
 const projects=sectionsFor(modern,'experience').find(s=>s.key==='projects')!;
 assert.throws(()=>fieldChange(modern,{...background,value:{headline:['Engineer']}}));
 assert.throws(()=>fieldChange(modern,{...background,value:{headline:'Engineer | AI',summary:['One']}}));
 assert.throws(()=>fieldChange(modern,{...skills,value:{tools:'A, B'}}));
 assert.throws(()=>fieldChange(modern,{...projects,value:[{name:'Example',stack:'One, Two'}]}));
 assert.deepEqual(fieldChange(modern,{...background,value:{headline:['AI'],summary:['Two\ncontinued','One']}}).p_replacement,[{headline:['AI'],summary:['Two\ncontinued','One']}]);
});

test('publication settings have their own panel, never duplicate content or empty projects',()=>{
 const modern:CandidateKnowledge={...data,knowledge:{...data.knowledge,projects:[],cv_usage:{limits:{cv:{summary:2},website:{summary:1}},show_grade:false,translations:{pt:{legacy:'Value'}}}}};
 assert(!sectionsFor(modern,'experience').some(s=>s.key==='cv_usage'||s.key==='projects'));
 assert.deepEqual(sectionsFor(modern,'publication').map(s=>s.key),['cv_usage']);
 assert(sectionsFor(modern,'profile').some(s=>s.key==='custom'));
});
test('academic average and confirmed expected graduation display clearly from canonical values',()=>{
 const average=renderToStaticMarkup(React.createElement(KnowledgeField,{path:'education',value:{average_self_reported_out_of_10:8,average_scale:10}}));
 assert.match(average,/8\.0\/10/);
 assert.doesNotMatch(average,/Average scale/);
 const course=renderToStaticMarkup(React.createElement(KnowledgeField,{path:'education_history',value:[{course:'Computer Science',start_date:'2023',end_date:'2027-07',status:'Cursando'}]}));
 assert.match(course,/Expected graduation/);
 assert.match(course,/July 2027/);
});
