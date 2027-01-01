import test from 'node:test';
import assert from 'node:assert/strict';
import {cvProfiles,cvChanges,cvUsedPaths,fingerprint} from '../app/cv/knowledge';
import {sectionsFor,fieldChange,type CandidateKnowledge} from '../lib/knowledge';
const source={
 candidate:'Example Candidate',contact:{phone:'123',recruitment_email:'test@example.invalid',linkedin:'https://example.invalid',private_note:'not CV'},
 background:{en:'Canonical summary',headline:'Engineer'},location:{country:'Brazil'},
 languages:{english:'Fluent English',spanish:'None'},education:{average_self_reported_out_of_10:8.2,average_scale:10,expected_graduation_year:2027},
 education_history:[{cv_id:'degree',course:'Computer Science',institution:'University',period:'2023–27',status:'Studying'}],
 employment_history:[{cv_id:'job',role:'Engineer',employer:'Company',period:'2025',responsibilities:['Built a test'],stack:['Next.js'],integrations:['Example API'],evidence:'Private proof'}],
 projects:[{cv_id:'project',name:'Demo',description:'Example',responsibilities:['Built app'],stack:['React'],metrics:{current_candidate_confirmed:'1M transactions'}}],
 skills:{frontend:['React','TypeScript'],backend:['Node.js'],evidence:{source:'Unrelated'}},
 cv_usage:{translations:{pt:{'background.en':{hash:fingerprint('Canonical summary'),value:'Resumo canônico'}}}},
};
const input=(s=source)=>({source:s,updated_at:'2027-01-01T00:00:00Z',revision:'revision'});
const snapshot=cvProfiles(input());
test('CV projects only canonical fields; translation is tied to source value',()=>{
 assert.equal(snapshot.profile.en.summary,'Canonical summary');assert.equal(snapshot.profile.pt.summary,'Resumo canônico');
 assert.equal(snapshot.profile.en.projects[0].metric,'1M transactions');
 const next=cvProfiles(input({...source,background:{...source.background,en:'Knowledge edit'}}));
 assert.equal(next.profile.en.summary,'Knowledge edit');assert.equal(next.profile.pt.summary,'Knowledge edit');
 assert.equal(next.profile.en.experience[0].ref,'job');
 assert.doesNotMatch(JSON.stringify(next.profile),/Private proof|Unrelated|private_note/);
});
test('CV edit changes same canonical facts, no copied CV override',()=>{
 const drafts=structuredClone(snapshot.profile);drafts.en.summary='Edit from CV';drafts.en.name='New Name';
 drafts.en.experience[0].role='Senior engineer';
 const change=cvChanges(snapshot,drafts);
 assert.deepEqual(change.background,{en:'Edit from CV',headline:'Engineer'});assert.equal(change.candidate,'New Name');
 assert.equal((change.employment_history as typeof source.employment_history)[0].evidence,'Private proof');
 assert.equal((change.employment_history as typeof source.employment_history)[0].role,'Senior engineer');
 assert.ok(!('cv_overrides' in change));
 const next=cvProfiles(input({...source,...change} as typeof source));
 assert.equal(next.profile.pt.name,'New Name');assert.equal(next.profile.pt.summary,'Edit from CV');
});
test('CV omission/reorder stores refs without deleting candidate facts',()=>{
 const drafts=structuredClone(snapshot.profile);drafts.en.experience=[];drafts.en.phone='';
 drafts.en.projects[0].description='New description';
 const change=cvChanges(snapshot,drafts);
 assert.ok(!('employment_history' in change));
 assert.ok(!('contact' in change));assert.equal((change.projects as typeof source.projects)[0].metrics.current_candidate_confirmed,'1M transactions');
 const next=cvProfiles(input({...source,...change} as typeof source));
 assert.equal(next.profile.en.experience.length,0);assert.equal(next.profile.pt.experience.length,1);
 assert.equal(next.profile.en.phone,'');assert.equal(next.profile.pt.phone,'123');
});
test('new CV rows and skills are added to Knowledge and reused, omitted existing facts preserved',()=>{
 const drafts=structuredClone(snapshot.profile);
 drafts.en.projects.push({name:'New project',description:'App',url:'',details:'Shipped',stack:'React'});
 drafts.en.groups[0].items=['TypeScript','New library'];
 const patch=cvChanges(snapshot,drafts);
 const skills=patch.skills as typeof source.skills;
 assert.deepEqual(skills.frontend,['React','TypeScript','New library']);
 assert.equal((patch.projects as typeof source.projects).length,2);
 const profile=cvProfiles(input({...source,...patch} as typeof source)).profile;
 assert.deepEqual(profile.en.groups[0].items,['TypeScript','New library']);
 assert.ok(profile.pt.groups[0].items.includes('React'));assert.equal(profile.en.projects.length,2);
});
test('CV tags identify actual source fields rather than creating second cards',()=>{
 const used=cvUsedPaths(source);
 for(const path of ['candidate','background.en','skills.frontend.0','employment_history.0.role','projects.0.metrics.current_candidate_confirmed','education.average_self_reported_out_of_10'])assert.ok(used.has(path),path);
 for(const path of ['employment_history.0.evidence','contact.private_note','education.expected_graduation_year','languages.spanish'])assert.ok(!used.has(path),path);
 const data:CandidateKnowledge={updated_at:'2027-01-01',identity_updated_at:null,identity:{},knowledge:source};
 for(const group of ['profile','experience','gather','education','other'] as const)assert.ok(sectionsFor(data,group).every(s=>!s.key.startsWith('cv_')));
 const bg=sectionsFor(data,'profile').find(s=>s.key==='background')!;
 assert.deepEqual(fieldChange(data,{...bg,value:{...source.background,en:'New'}}).p_replacement,[{...source.background,en:'New'}]);
});
test('conflicting edits to one factual field are not silently chosen',()=>{
 const drafts=structuredClone(snapshot.profile);drafts.en.name='One';drafts.pt.name='Two';
 assert.throws(()=>cvChanges(snapshot,drafts),/conflict/);
});

test('existing job stack and integrations render and edit through canonical Knowledge',()=>{
 assert.equal(snapshot.profile.en.experience[0].stack,'Next.js');
 assert.equal(snapshot.profile.pt.experience[0].integrations,'Example API');
 const used=cvUsedPaths(source);assert.ok(used.has('employment_history.0.stack'));assert.ok(used.has('employment_history.0.integrations'));
 const drafts=structuredClone(snapshot.profile);drafts.en.experience[0].integrations='Example API, Another API';
 const change=cvChanges(snapshot,drafts);assert.deepEqual((change.employment_history as typeof source.employment_history)[0].integrations,['Example API','Another API']);
 assert.deepEqual((change.employment_history as typeof source.employment_history)[0].stack,['Next.js']);
});
