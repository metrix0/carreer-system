import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteUsedPaths} from '../lib/website-knowledge.mjs';

test('website labels distinguish approved source fields from CV-only and private values',()=>{
 const data={
  background:{en:'Example summary',headline:'Engineer'},
  education_history:[{institution:'UNESP',course:'Science',period:'2027'}],
  projects:[{name:'iMenu',stack:['React'],metrics:'private'}],
  employment_history:[{employer:'Other'}, {employer:'MediaLaunch',role:'Developer',responsibilities:['Built apps'],manager:'Private'}],
  skills:{frontend:['React','CSS','invalid@example.org'],other:['private']},
  contact:{recruitment_email:'private'},location:{country:'Brazil',city:'Example',state:'SP'}
 };
 const used=websiteUsedPaths(data);
 assert.deepEqual([...used].sort(),[
  'background.en','background.headline','education_history.0.course','education_history.0.institution','education_history.0.period',
  'employment_history.1.employer','employment_history.1.responsibilities','employment_history.1.role',
  'location.city','location.country','location.state','skills.frontend.0','skills.frontend.1'
 ]);
 const prefs={hidden:['background.en'],row_order:{employment_history:[],projects:[]},skill_groups:[{label:'Selected',refs:[{key:'frontend',value:'CSS'}]}]};
 const limited=websiteUsedPaths({...data,cv_usage:{en:prefs,pt:prefs}});
 assert(!limited.has('background.en'));
 assert(!limited.has('skills.frontend.0'));
 assert(limited.has('skills.frontend.1'));
 assert(![...limited].some(path=>path.startsWith('employment_history.')||path.startsWith('projects.')));
 assert.equal(websiteUsedPaths({}).size,0);
});
