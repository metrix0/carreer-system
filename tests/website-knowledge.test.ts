import test from 'node:test';
import assert from 'node:assert/strict';
import {publicProfile,websiteUsedPaths} from '../lib/website-knowledge.mjs';
test('website limits use source order without identity allowlists and exclude private fields',()=>{
 const limits={employment_history:1,education_history:1,skills:{frontend:3}};
 const data={background:{en:'Example summary',headline:'Engineer'},education_history:[{institution:'New university',course:'Science',period:'2027'}],
 employment_history:[{employer:'New company',role:'Developer',responsibilities:['Built apps'],manager:'Private'},{employer:'Other'}],
 skills:{frontend:['React','CSS','invalid@example.org'],other:['private']},contact:{recruitment_email:'private'},location:{country:'Brazil',city:'Example',state:'SP'},cv_usage:{limits:{website:limits}}};
 const used=websiteUsedPaths(data);
 assert.deepEqual([...used].sort(),['background.en','background.headline','education_history.0.course','education_history.0.institution','education_history.0.period','employment_history.0.employer','employment_history.0.responsibilities','employment_history.0.role','location.city','location.country','location.state','skills.frontend.0','skills.frontend.1']);
 assert.equal(publicProfile(data,'en').jobs[0][0],'New company');
 assert.doesNotMatch(JSON.stringify(publicProfile(data,'en')),/Private|invalid@example/);
 const limited=websiteUsedPaths({...data,cv_usage:{limits:{website:{employment_history:0,education_history:0,skills:{frontend:1}}}}});
 assert(limited.has('skills.frontend.0'));assert(!limited.has('skills.frontend.1'));assert(![...limited].some(path=>path.startsWith('employment_history.')));
 assert.equal(websiteUsedPaths({}).size,0);
});
