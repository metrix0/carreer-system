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
  assert.deepEqual([...new Set(sections.map(s=>s.group))].sort(),['education','experience','profile']);
  const summary=sections.find(s=>s.key==='cv_profile')!;
  assert.deepEqual(summary.value,{name:'Synthetic Candidate',summary:{en:'English summary','pt-BR':'Resumo'}});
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

test('shared canonical CV fields appear once, and only localized or new content becomes CV-specific evidence',()=>{
 const example={...raw,phone:'123',headline:'Engineer',en:{experience:[{role:'Software engineer',employer:'Studio',period:'2025',responsibilities:['Built a test']}]},experience:[{role:'Developer',employer:'Studio',period:'2025',responsibilities:['Built a test']}],projects:[{name:'Demo',description:'Project',stack:['React']}],education:[{course:'Computer science',institution:'University',period:'2023–2027'}],average:'8.2'};
 const {profile}=cvProfiles(example);
 const knowledge={candidate:'Synthetic Candidate',contact:{phone:'123'},background:{en:'English summary',pt_br:'Resumo'},employment_history:example.experience,projects:example.projects,education_history:example.education,education:{average_self_reported_out_of_10:8.2},skills:{frontend:['React']}};
 const sections=cvKnowledgeSections(profile,knowledge);
 const profileCard=sections.find(s=>s.key==='cv_profile')!;
 assert.deepEqual(profileCard.value,{headline:'Engineer'});
 assert.deepEqual(sections.find(s=>s.key==='cv_experience')?.value,{en:[{entry:'Studio',role:'Software engineer'}]});
 assert.equal(sections.some(s=>['cv_projects','cv_skills','cv_education','cv_qualifications'].includes(s.key)),false);
 profile.en.groups[0].items.push('Vue');
 assert.deepEqual(cvKnowledgeSections(profile,knowledge).find(s=>s.key==='cv_skills')?.value,{en:[{category:'Frontend',skills:['Vue']}]});
});
