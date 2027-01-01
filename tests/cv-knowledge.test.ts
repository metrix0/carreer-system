import test from 'node:test';
import assert from 'node:assert/strict';
import {cvProfiles,cvOverrides,cvKnowledgeSections,readCvOverrides} from '../app/cv/knowledge';
import {fieldChange,sectionsFor,matchesSection,type CandidateKnowledge,type KnowledgeSection} from '../lib/knowledge';

const raw={version:1,updated_at:'2026-01-01',name:'Synthetic Candidate',summary:'English summary',pt:{summary:'Resumo'},
  groups:{frontend:['React']},experience:[{role:'Developer',responsibilities:['Built a test']}],
  education:[{course:'Computer science'}],projects:[{name:'Demo'}],cv_override_expected:[]};

test('inherited Knowledge is live and save stores only explicit textual differences',()=>{
  const {base,profile}=cvProfiles(raw);
  const edits={en:{...profile.en,summary:'Custom CV summary',phone:'',photo:'local-only',groups:[]},pt:profile.pt};
  assert.deepEqual(cvOverrides(base,edits),{en:{summary:'Custom CV summary',groups:[]}});
  assert.deepEqual(cvOverrides(base,profile),{});
  const updated=cvProfiles({...raw,name:'New canonical name',cv_override_expected:[cvOverrides(base,edits)]});
  assert.equal(updated.profile.en.name,'New canonical name');
  assert.equal(updated.profile.en.summary,'Custom CV summary');
  assert.deepEqual(updated.profile.en.groups,[]);
  assert.equal(updated.profile.pt.summary,'Resumo');
  assert.deepEqual(cvOverrides(updated.base,{en:updated.base.en,pt:updated.profile.pt}),{});
});
test('CV cards are categorized, localized, and cannot be written as duplicate Knowledge',()=>{
  const {profile}=cvProfiles(raw);
  const sections=cvKnowledgeSections(profile);
  assert.deepEqual([...new Set(sections.map(s=>s.group))].sort(),['education','experience','gather','profile']);
  const summary=sections.find(s=>s.key==='cv_profile')!;
  assert.deepEqual(summary.value,{en:{name:'Synthetic Candidate',summary:'English summary'},'pt-BR':{name:'Synthetic Candidate',summary:'Resumo'}});
  const data:CandidateKnowledge={updated_at:'2026-01-01',identity_updated_at:null,identity:{private:'hidden'},knowledge:{cv_overrides:{en:{summary:'saved'}},other:'value'}};
  assert.deepEqual(sectionsFor(data,'other').map(s=>s.key),['other']);
  const card:KnowledgeSection={...summary,source:'cv'};
  assert.equal(matchesSection(card,'English summary'),true);
  assert.throws(()=>fieldChange(data,card));
});
test('malformed and private fields cannot leak into rendered overrides',()=>{
  const result=readCvOverrides({en:{summary:'Approved',photo:'PRIVATE',identity:'PRIVATE',
    experience:[{role:'Developer',employer:'Org',period:'2025',details:'Work',salary:'PRIVATE'}],
    groups:[{label:'Web',items:['React'],notes:'PRIVATE'}]},pt:{education:[{course:'x'}]}});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  assert.equal(result.en?.summary,'Approved');
  assert.deepEqual(result.en?.groups,[{label:'Web',items:['React']}]);
  assert.equal(result.pt,undefined);
});
