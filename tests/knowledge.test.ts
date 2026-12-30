import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {fieldChange,sectionsFor,matchesSection,knowledgeLabel,type CandidateKnowledge} from '../lib/knowledge';
import KnowledgeField from '../components/knowledge-value';
test('knowledge renders new fields, nested arrays and explicit false, zero and missing values',()=>{
 const html=renderToStaticMarkup(React.createElement(KnowledgeField,{value:{future_field:'Visible future data',nested:[{answer:false,score:0,missing:null}],text:'first\\nsecond',link:'javascript:alert(1)'}}));
 for(const text of ['Future field','Visible future data','No','0','Not provided','first\nsecond'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('href="javascript:'));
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
test('adding a prerequisite, custom knowledge and private identity use distinct fields',()=>{
  const rules=sectionsFor(data,'gather').find(s=>s.key==='gather_prerequisites')!;
  assert.deepEqual(fieldChange(data,{...rules,value:{languages:['English']}}),{
    p_identity:false,p_key:'gather_prerequisites',p_expected:[],p_replacement:[{languages:['English']}]
  });
  const custom=sectionsFor(data,'other')[0];
  assert.deepEqual(fieldChange(data,custom).p_expected,[null]);
  const identity=fieldChange(data,sectionsFor(data,'identity')[0]);
  assert.equal(identity.p_identity,true);
  assert.deepEqual(identity.p_expected,['Private']);
  assert.equal(knowledgeLabel('constructor'),'Constructor');
});
