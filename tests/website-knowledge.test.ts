import test from 'node:test';
import assert from 'node:assert/strict';
import {publicProfile,websiteUsedPaths} from '../lib/website-knowledge.mjs';
test('website limits use source order without identity allowlists and exclude private fields',()=>{
 const limits={employment_history:1,education_history:1,summary:2,headline:2};
 const data={background:{summary:['Example summary'],headline:['Engineer']},education_history:[{institution:'New university',course:'Science',period:'2027'}],
 employment_history:[{employer:'New company',role:'Developer',responsibilities:['Built apps'],manager:'Private'},{employer:'Other'}],
 skills:[{label:'Frontend',items:['React','CSS','invalid@example.org'],limits:{website:3,cv:3}},{label:'Other',items:['private'],limits:{website:0,cv:0}}],contact:{recruitment_email:'private'},location:{country:'Brazil',city:'Example',state:'SP'},cv_usage:{limits:{website:limits}}};
 const used=websiteUsedPaths(data);
 assert.deepEqual([...used].sort(),['background.headline.0','background.summary.0','education_history.0.course','education_history.0.institution','education_history.0.period','employment_history.0.employer','employment_history.0.responsibilities.0','employment_history.0.role','location.city','location.country','location.state','skills.0.items.0','skills.0.items.1','skills.0.label']);
 assert.equal(publicProfile(data,'en').jobs[0][0],'New company');
 assert.doesNotMatch(JSON.stringify(publicProfile(data,'en')),/Private|invalid@example/);
 const limited=websiteUsedPaths({...data,skills:[{...data.skills[0],limits:{website:1,cv:1}}],cv_usage:{limits:{website:{employment_history:0,education_history:0}}}});
 assert(limited.has('skills.0.items.0'));assert(!limited.has('skills.0.items.1'));assert(![...limited].some(path=>path.startsWith('employment_history.')));
 assert.equal(websiteUsedPaths({}).size,0);
});
