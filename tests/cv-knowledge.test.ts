import test from 'node:test';
import assert from 'node:assert/strict';
import {cvProfiles,cvChanges} from '../app/cv/knowledge';
import {sectionsFor,fieldChange,type CandidateKnowledge} from '../lib/knowledge';
const raw={revision:'revision',updated_at:'2027-01-01T12:00:00Z',knowledge:{
  candidate:'Example',headline:{en:'Engineer',pt_br:'Engenheiro'},background:{en:'Original summary',pt_br:'Resumo original'},
  contact:{phone:'123',recruitment_email:'example@example.org',extra:'Preserve'},languages:{english:'Fluente',spanish:'None'},
  education:{average_self_reported_out_of_10:8.2,evidence:'Preserve'},
  education_history:[{course:'Computação',course_en:'Computer Science',institution:'University',period:'2023–2027',evidence:'Keep'}],
  employment_history:[{role:'Dev',role_en:'Developer',employer:'Example Co',responsibilities:['Original'],responsibilities_en:['English'],evidence:'Keep'}],
  projects:[{name:'Demo',description:'Example',metrics:{confirmed:'Keep'}}],skills:{frontend:['React'],additional_recorded_experience:['Testing']}}};
test('ordinary canonical edits work in both directions and preserve translations',()=>{
 const snapshot=cvProfiles(raw);const {profile}=snapshot;
 assert.equal(profile.en.summary,'Original summary');assert.equal(profile.pt.summary,'Resumo original');
 assert.equal(profile.en.languages,'Fluent English');
 const patch=cvChanges(snapshot,{...profile,en:{...profile.en,summary:'New summary',headline:'New headline',phone:'321'}});
 assert.deepEqual(patch,{headline:{en:'New headline',pt_br:'Engenheiro'},background:{en:'New summary',pt_br:'Resumo original'},contact:{phone:'321',recruitment_email:'example@example.org',extra:'Preserve'}});
 const updated=cvProfiles({...raw,knowledge:{...raw.knowledge,...patch}});
 assert.equal(updated.profile.en.summary,'New summary');assert.equal(updated.profile.pt.phone,'321');
 assert.deepEqual(cvChanges(snapshot,profile),{});
});
test('shared records preserve metadata; hiding a CV row does not delete Knowledge',()=>{
 const snapshot=cvProfiles(raw),{profile}=snapshot;
 const patch=cvChanges(snapshot,{...profile,en:{...profile.en,experience:[{...profile.en.experience[0],details:'Updated English'}],projects:[]}});
 assert.deepEqual(patch.employment_history,[{...raw.knowledge.employment_history[0],responsibilities_en:['Updated English']}]);
 assert.deepEqual(patch.projects,[{...raw.knowledge.projects[0],include_in_cv:false}]);
 const result=cvProfiles({...raw,knowledge:{...raw.knowledge,...patch}});
 assert.equal(result.profile.pt.experience[0].details,'Original');assert.equal(result.profile.en.projects.length,0);
});
test('ordinary cards carry CV badges, no separate CV-only sections',()=>{
 const data:CandidateKnowledge={knowledge:raw.knowledge,identity:{},updated_at:raw.updated_at,identity_updated_at:null};
 const sections=sectionsFor(data,'profile');
 assert.deepEqual(sections.map(s=>s.key),['candidate','contact','headline','background']);
 assert.ok(sections.every(s=>s.cvLinked));
 const summary=sections.find(s=>s.key==='background')!;
 const change=fieldChange(data,{...summary,value:{en:'Edited in Knowledge',pt_br:'Resumo original'}});
 assert.equal(cvProfiles({...raw,knowledge:{...raw.knowledge,background:change.p_replacement[0]}}).profile.en.summary,'Edited in Knowledge');
});
