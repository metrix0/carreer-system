import test from 'node:test';
import assert from 'node:assert/strict';
import {cvProfiles,cvUsedPaths,cvGenerationProfile} from '../app/cv/knowledge';
import {currentEducationHeading,draftPeriod} from '../app/cv/draft';
import {approvedProfile} from '../server/cv/profile';
import {customize} from '../server/cv/content';
import {printInput} from '../server/cv/builder';
import {publicProfile,websiteUsedPaths} from '../lib/website-knowledge.mjs';
import {fingerprint} from '../lib/publication.mjs';
import {sectionsFor,fieldChange,type CandidateKnowledge,type KnowledgeValue} from '../lib/knowledge';
const caps={employment_history:2,education_history:1,projects:1,summary:3,headline:2};
const source={
 candidate:'Example Candidate',contact:{phone:'123',recruitment_email:'test@example.invalid',private_note:'not CV'},
 background:{summary:['Canonical summary'],headline:['Engineer']},location:{country:'Brazil'},
 languages:{english:'Fluent English',spanish:'None'},education:{average_self_reported_out_of_10:8.2,average_scale:10},
 education_history:[{course:'Computer Science',institution:'University',period:'2023–27'}],
 employment_history:[{role:'Engineer',employer:'Company',period:'2025',responsibilities:['Built a test'],stack:['Next.js'],evidence:'Private proof'},{role:'Developer',employer:'New employer',period:'2026',responsibilities:['Second'],stack:[],evidence:''},{role:'Third',employer:'Other',period:'2024',responsibilities:[],stack:[],evidence:''}],
 projects:[{name:'Demo',description:'Example',responsibilities:['Built app'],stack:['React'],metrics:{current_candidate_confirmed:'1M transactions'}}],
 skills:[{label:'Frontend',items:['React','TypeScript','CSS'],limits:{cv:2,website:2}},{label:'Backend & APIs',items:['Node.js'],limits:{cv:1,website:1}}],
 cv_usage:{limits:{cv:caps,website:{...caps,employment_history:1}},show_grade:false,translations:{pt:{[fingerprint('Canonical summary')]:'Resumo canônico',[fingerprint('Engineer')]:'Engenheiro'}}},
};
const input=(s:unknown=source)=>({source:s,updated_at:'2027-01-01T00:00:00Z',revision:'revision'});
test('the CV headline uses the localized, visible program in progress', () => {
 const course = 'Bachelor’s degree in Computer Science';
 const enrolled = {
  ...source,
  education_history: [{course, institution:'Example University (EXU)', start_date:'2023', status:'Cursando'}],
  cv_usage: {...source.cv_usage, translations:{pt:{[fingerprint(course)]:'Bacharelado em Ciência da Computação'}}},
 };
 const {profile} = cvProfiles(input(enrolled));
 assert.equal(currentEducationHeading(profile.en)?.text,'Computer Science student at EXU');
 assert.equal(currentEducationHeading(profile.pt)?.text,'Ciência da Computação · EXU');
 assert.ok(cvUsedPaths(enrolled).has('education_history.0.status'));

 const completed = {...enrolled, education_history:[{...enrolled.education_history[0], status:'Completed'}]};
 assert.equal(currentEducationHeading(cvProfiles(input(completed)).profile.en), undefined);
 assert.ok(!cvUsedPaths(completed).has('education_history.0.status'));

 const hidden = {...enrolled, cv_usage:{...enrolled.cv_usage, limits:{
  ...enrolled.cv_usage.limits, cv:{...caps, education_history:0},
 }}};
 assert.equal(currentEducationHeading(cvProfiles(input(hidden)).profile.en), undefined);
});

test('all outputs use source order and numerical prefixes; no entry IDs needed',()=>{
 const profile=cvProfiles(input()).profile;
 assert.deepEqual(profile.en.experience.map(r=>r.employer),['Company','New employer']);
 assert.deepEqual(publicProfile(source,'en').jobs.map(r=>r[0]),['Company']);
 assert.deepEqual(profile.en.groups[0].items,['React','TypeScript']);
 assert.equal(profile.en.projects[0].metric,'1M transactions');
 assert.doesNotMatch(JSON.stringify(profile),/Private proof|Unrelated|private_note/);
 const next={...source,employment_history:[{role:'New',employer:'Future company',period:'2027',responsibilities:[],stack:[],evidence:''},...source.employment_history.slice(1)],skills:[{...source.skills[0],items:['CSS','React','New library']},source.skills[1]]};
 assert.deepEqual(cvProfiles(input(next)).profile.en.experience.map(r=>r.employer),['Future company','New employer']);
 assert.deepEqual(publicProfile(next,'en').jobs.map(r=>r[0]),['Future company']);
 assert.deepEqual(cvProfiles(input(next)).profile.en.groups[0].items,['CSS','React']);
 assert.deepEqual(publicProfile(next,'en').skills[0],['Frontend',['CSS','React']]);
 const deleted={...source,employment_history:source.employment_history.slice(1)};
 assert.deepEqual(cvProfiles(input(deleted)).profile.en.experience.map(r=>r.employer),['New employer','Other']);
});
test('translations follow source text on reorder, not a row ID or index',()=>{
 const profile=cvProfiles(input()).profile;
 assert.deepEqual(profile.pt.summary,['Resumo canônico']);assert.equal(profile.pt.experience[0].role,'Engenheiro');
 const next={...source,background:{...source.background,summary:['Knowledge edit']},employment_history:[source.employment_history[1],source.employment_history[0]]};
 const pt=cvProfiles(input(next)).profile.pt;
 assert.deepEqual(pt.summary,['Knowledge edit']);assert.equal(pt.experience[1].role,'Engenheiro');
 assert.equal(publicProfile({...next,cv_usage:{...next.cv_usage,limits:{cv:caps,website:caps}}},'pt').jobs[1][1],'Engenheiro');
});
test('badges reflect actual prefixes and retain private fields in Knowledge only',()=>{
 const cv=cvUsedPaths(source),website=websiteUsedPaths(source);
 for(const path of ['candidate','background.summary.0','skills.0.items.0','employment_history.0.role','employment_history.0.responsibilities.0','employment_history.1.role','projects.0.metrics.current_candidate_confirmed'])assert.ok(cv.has(path),path);
 for(const path of ['employment_history.0.evidence','employment_history.2.role','skills.0.items.2','education.average_self_reported_out_of_10','contact.private_note','languages.spanish'])assert.ok(!cv.has(path),path);
 assert(website.has('employment_history.0.role'));assert(!website.has('employment_history.1.role'));
 const data:CandidateKnowledge={updated_at:'2027-01-01',identity_updated_at:null,identity:{},knowledge:source};
 const limits=sectionsFor(data,'publication').find(s=>s.key==='cv_usage')!;
 assert.deepEqual(limits.value,{limits:source.cv_usage.limits,show_grade:false});
 const update=fieldChange(data,{...limits,value:{limits:{cv:{employment_history:1},website:{employment_history:0}},show_grade:false}});
 assert.deepEqual((update.p_replacement[0] as typeof source.cv_usage).translations,source.cv_usage.translations);
 assert.throws(()=>fieldChange(data,{...limits,value:{limits:{cv:{employment_history:-1}},show_grade:false}}));
});

test('summary limits, categories and per-entry translations do not depend on punctuation or other entries',()=>{
 const revised={...source,background:{headline:['Engineer | Designer','AI'],summary:['First\nparagraph','Second','Third','Fourth']},skills:[{label:'New category',items:['A, B','Second'],limits:{cv:2,website:1}},...source.skills],cv_usage:{...source.cv_usage,limits:{cv:{...caps,summary:3},website:{...caps,summary:2,experience_summary:{start:2,count:1}}},translations:{pt:{[fingerprint('Second')]:'Segundo',[fingerprint('Built a test')]:'Tradução'}}}};
 const website=publicProfile(revised,'en');assert.deepEqual(website.headline,['Engineer | Designer','AI']);
 assert.deepEqual(website.summary,['First paragraph','Second']);assert.deepEqual(website.experience_summary,['Third']);
 assert.deepEqual(website.skills[0],['New category',['A, B']]);
 const pt=cvProfiles(input(revised)).profile.pt;assert.deepEqual(pt.summary,['First\nparagraph','Segundo','Third']);assert.deepEqual(pt.headline,['Engineer | Designer','AI']);
 const updated={...revised,employment_history:[{...revised.employment_history[0],responsibilities:['New','Built a test']},...revised.employment_history.slice(1)]};
 assert.deepEqual(cvProfiles(input(updated)).profile.pt.experience[0].responsibilities,['New','Tradução']);
});

test('canonical dates render in both languages and tag their factual fields, including partial dates',()=>{
 const dated={...source,employment_history:[
  {role:'Engineer',employer:'Example',start_date:'2026-05-18',responsibilities:['One']},
  {role:'Developer',employer:'Previous',start_date:'2021',end_date:'2023',responsibilities:['Two']},
 ],education_history:[{course:'Science',institution:'School',start_date:'2023',end_date:'2027'}]};
 const profile=cvProfiles(input(dated as unknown as typeof source)).profile;
 assert.equal(draftPeriod(profile.en.experience[0].dates,'en'),'May 2026–Present');
 assert.equal(draftPeriod(profile.pt.experience[0].dates,'pt'),'Mai 2026–Atual');
 assert.equal(draftPeriod(profile.en.experience[1].dates,'en'),'2021–2023');
 assert.equal(draftPeriod(profile.en.education[0].dates,'en'),'2023–2027');
 assert.equal(publicProfile(dated,'en').jobs[0][2],draftPeriod(profile.en.experience[0].dates,'en'));
 assert.equal(publicProfile(dated,'pt').jobs[0][2],draftPeriod(profile.pt.experience[0].dates,'pt'));
 assert.deepEqual(publicProfile(dated,'en').education[0],['School','Science · 2023–2027']);
 const marks=cvUsedPaths(dated as unknown as Record<string,KnowledgeValue>),website=websiteUsedPaths(dated);
 for(const key of ['employment_history.0.start_date','education_history.0.start_date','education_history.0.end_date']){
  assert(marks.has(key),key);assert(website.has(key),key);
 }
 assert(marks.has('employment_history.1.end_date'));assert(!marks.has('employment_history.0.period'));
 const newer={...dated,employment_history:[{...dated.employment_history[0],start_date:'2025-01',end_date:'2026-06'}]};
 assert.equal(publicProfile(newer,'en').jobs[0][2],'Jan 2025–Jun 2026');
});

test('the generator and manual CV use the same structured snapshot, including punctuation and translations',()=>{
 const updated={...source,background:{summary:['One\ncontinued','Two','Three','Hidden'],headline:['Engineer | Designer','Applied AI','Hidden']},
 employment_history:[{...source.employment_history[0],responsibilities:['One\ncontinued','Two, three'],start_date:'2026-05-18'},{...source.employment_history[1],responsibilities:['Second']}],
 projects:[{...source.projects[0],stack:['A, B','C'],responsibilities:['One\ncontinued','Two']}],cv_usage:{...source.cv_usage,translations:{en:{[fingerprint('Engineer | Designer')]:'Lead | Designer'}}}};
 const payload=input(updated);
 const snapshot=cvProfiles(payload),draft=snapshot.profile.en;
 const dto=cvGenerationProfile(snapshot);
 assert(!Object.hasOwn(dto,'phone'));assert(!Object.hasOwn(dto,'email'));
 const profile=approvedProfile(dto,'en');
 const change=customize(profile,{id:'',updated_at:'',company:'Test',position:'Engineer',description:'Test',requirements:'Test',importance:null},'en',
 {skill_order:[],skill_badges:[],experience_order:[],project_order:[],achievement_order:[],cover_letter:{opening:0,evidence:[],closing:0}});
 const generated=printInput(payload,profile,change,'en').draft;
 assert.deepEqual(generated.summary,['One\ncontinued','Two','Three']);
 assert.deepEqual(generated.headline,['Lead | Designer','Applied AI']);
 assert.deepEqual(generated.experience[0].responsibilities,['One\ncontinued','Two, three']);
 assert.deepEqual(generated.projects[0].stack,['A, B','C']);
 assert.deepEqual(generated.projects[0].responsibilities,['One\ncontinued','Two']);
 assert.deepEqual(generated.experience[0].dates,{start_date:'2026-05-18',end_date:''});
 assert.deepEqual(generated,{...draft,photo:''});
 assert.doesNotMatch(JSON.stringify(generated),/Hidden|Private proof/);
});
