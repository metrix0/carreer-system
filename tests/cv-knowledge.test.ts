import test from 'node:test';
import assert from 'node:assert/strict';
import {cvProfiles,cvUsedPaths} from '../app/cv/knowledge';
import {publicProfile,websiteUsedPaths} from '../lib/website-knowledge.mjs';
import {fingerprint} from '../lib/publication.mjs';
import {sectionsFor,fieldChange,type CandidateKnowledge} from '../lib/knowledge';
const caps={employment_history:2,education_history:1,projects:1,skills:{frontend:2,backend:1}};
const source={
 candidate:'Example Candidate',contact:{phone:'123',recruitment_email:'test@example.invalid',private_note:'not CV'},
 background:{en:'Canonical summary',headline:'Engineer'},location:{country:'Brazil'},
 languages:{english:'Fluent English',spanish:'None'},education:{average_self_reported_out_of_10:8.2,average_scale:10},
 education_history:[{course:'Computer Science',institution:'University',period:'2023–27'}],
 employment_history:[{role:'Engineer',employer:'Company',period:'2025',responsibilities:['Built a test'],stack:['Next.js'],evidence:'Private proof'},{role:'Developer',employer:'New employer',period:'2026',responsibilities:['Second'],stack:[],evidence:''},{role:'Third',employer:'Other',period:'2024',responsibilities:[],stack:[],evidence:''}],
 projects:[{name:'Demo',description:'Example',responsibilities:['Built app'],stack:['React'],metrics:{current_candidate_confirmed:'1M transactions'}}],
 skills:{frontend:['React','TypeScript','CSS'],backend:['Node.js'],evidence:{source:'Unrelated'}},
 cv_usage:{limits:{cv:caps,website:{...caps,employment_history:1}},show_grade:false,translations:{pt:{[fingerprint('Canonical summary')]:'Resumo canônico',[fingerprint('Engineer')]:'Engenheiro'}}},
};
const input=(s=source)=>({source:s,updated_at:'2027-01-01T00:00:00Z',revision:'revision'});
test('all outputs use source order and numerical prefixes; no entry IDs needed',()=>{
 const profile=cvProfiles(input()).profile;
 assert.deepEqual(profile.en.experience.map(r=>r.employer),['Company','New employer']);
 assert.deepEqual(publicProfile(source,'en').jobs.map(r=>r[0]),['Company']);
 assert.deepEqual(profile.en.groups[0].items,['React','TypeScript']);
 assert.equal(profile.en.projects[0].metric,'1M transactions');
 assert.doesNotMatch(JSON.stringify(profile),/Private proof|Unrelated|private_note/);
 const next={...source,employment_history:[{role:'New',employer:'Future company',period:'2027',responsibilities:[],stack:[],evidence:''},...source.employment_history.slice(1)],skills:{...source.skills,frontend:['CSS','React','New library']}};
 assert.deepEqual(cvProfiles(input(next)).profile.en.experience.map(r=>r.employer),['Future company','New employer']);
 assert.deepEqual(publicProfile(next,'en').jobs.map(r=>r[0]),['Future company']);
 assert.deepEqual(cvProfiles(input(next)).profile.en.groups[0].items,['CSS','React']);
 assert.deepEqual(publicProfile(next,'en').skills[0],['Frontend','CSS, React']);
 const deleted={...source,employment_history:source.employment_history.slice(1)};
 assert.deepEqual(cvProfiles(input(deleted)).profile.en.experience.map(r=>r.employer),['New employer','Other']);
});
test('translations follow source text on reorder, not a row ID or index',()=>{
 const profile=cvProfiles(input()).profile;
 assert.equal(profile.pt.summary,'Resumo canônico');assert.equal(profile.pt.experience[0].role,'Engenheiro');
 const next={...source,background:{...source.background,en:'Knowledge edit'},employment_history:[source.employment_history[1],source.employment_history[0]]};
 const pt=cvProfiles(input(next)).profile.pt;
 assert.equal(pt.summary,'Knowledge edit');assert.equal(pt.experience[1].role,'Engenheiro');
 assert.equal(publicProfile({...next,cv_usage:{...next.cv_usage,limits:{cv:caps,website:caps}}},'pt').jobs[1][1],'Engenheiro');
});
test('badges reflect actual prefixes and retain private fields in Knowledge only',()=>{
 const cv=cvUsedPaths(source),website=websiteUsedPaths(source);
 for(const path of ['candidate','background.en','skills.frontend.0','employment_history.0.role','employment_history.1.role','projects.0.metrics.current_candidate_confirmed'])assert.ok(cv.has(path),path);
 for(const path of ['employment_history.0.evidence','employment_history.2.role','skills.frontend.2','education.average_self_reported_out_of_10','contact.private_note','languages.spanish'])assert.ok(!cv.has(path),path);
 assert(website.has('employment_history.0.role'));assert(!website.has('employment_history.1.role'));
 const data:CandidateKnowledge={updated_at:'2027-01-01',identity_updated_at:null,identity:{},knowledge:source};
 const limits=sectionsFor(data,'experience').find(s=>s.key==='cv_usage')!;
 assert.deepEqual(limits.value,{limits:source.cv_usage.limits,show_grade:false});
 const update=fieldChange(data,{...limits,value:{limits:{cv:{employment_history:1},website:{employment_history:0}},show_grade:false}});
 assert.deepEqual((update.p_replacement[0] as typeof source.cv_usage).translations,source.cv_usage.translations);
 assert.throws(()=>fieldChange(data,{...limits,value:{limits:{cv:{employment_history:-1}},show_grade:false}}));
});
