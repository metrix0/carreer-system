import { day, type Board, type Job } from '../lib/board';
export function preview():Board {
  const submissionDetails={
    custom_answers:[{question:'When can you start?',answer:'Immediately.'}],
    other_answers:[
      {question:'CV attached',answer:'CVen.pdf'},
      {question:'Salary expectation',answer:'R$ 4,000 per month'},
    ],
  };
  const now=Date.now();
  const when=(days:number)=>new Date(now+days*86400000).toISOString();
  const portals=['LinkedIn','Indeed','Gupy','Eureca'];
  const sample:[string,string,number,number][]=[
    ['Linear','Product Engineer',5,2], ['Vercel','Frontend Engineer',4,5],
    ['Notion','Full Stack Developer',4,3],['Stripe','Backend Engineer',3,7],
    ['Figma','Software Engineer',3,11],['Ramp','Platform Engineer',2,4],
    ['Resend','Developer Relations',1,9],['Loom','Engineering Intern',0,14],
    ['Mercury','Full Stack Engineer',4,0],['Supabase','Developer Advocate',4,-1],
    ['Arcade','Frontend Developer',3,-2],['Railway','Backend Engineer',3,-3],
    ['Pitch','Product Engineer',2,-4],['Framer','Frontend Engineer',4,-5],
    ['Raycast','Software Engineer',3,-6],['Coda','Graduate Developer',1,-7],
    ['Sentry','API Developer',4,8],['Brex','Data Engineer',3,6],
    ['Webflow','UI Engineer',5,12],['Zapier','Automation Engineer',4,10],
    ['Clerk','Developer Advocate',2,3],['Arc','App Developer',4,9],
    ['Vimeo','Web Developer',2,-8],['Asana','Mobile Developer',3,-9],
    ['Twilio','API Engineer',4,-10],['GitLab','DevOps Engineer',4,-11],
    ['Intercom','AI Engineer',5,-12],['Render','Cloud Engineer',2,-13],
    ['PostHog','Product Engineer',4,-14],['Fly.io','Platform Engineer',3,-15]
  ];
  const jobs=sample.map(([company,position,importance,offset],i):Job=>({
    id:String(i),source_key:String(i),company,position,importance,
    responsible:'Agent',remote:'Remote · Brazil',updated_at:when(0),
    created_at:when(offset>0?-(i%8):offset-2),
    stage:offset>0?'discovered':i===9?'interview':'subscribed',submission_verified:offset<=0,
    submitted_at:offset<=0?when(offset):null,deadline:offset>0?day(new Date(when(offset))):null,
    confirmation:offset<=0?'Confirmed by employer':'',submission_details:offset<=0?submissionDetails:null,
    portal:portals[i%4],source_url:'https://example.com/jobs/'+i,contract_type:'Full time',
    salary:i%3?'Not disclosed':'R$ 4,000 – 6,000',eligibility:'Fully remote from Brazil.',
    requirements:'TypeScript, React and experience working with APIs.',
    importance_reason:importance===5?'Priority role for personal review.':'Matches the saved skills and work preferences.',
    outcome:i===15?'closed':'active',notes:'',next_action:''
  }));
  return {jobs,portals:portals.map((portal,i)=>({portal,state:i===2?'login':'active',url:'https://example.com',reason:i===2?'Sign in again':'',checked_at:new Date(now-300000).toISOString()})),
    actions:[9,11,13,14,22,23,24,25,26,27,28,29].map((id,i)=>({
      id:'t'+i,application_id:String(id),
      title:['Interview invitation','Technical screening','Recruiter call','Next round'][i%4],
      status:'pending',last_stage:jobs[id].stage,responsible:'Candidate',deadline:null,
      url:'https://mail.google.com/mail/u/0/#all/demo'+i,notes:'',created_at:when(-i),
      completed_at:null,gmail_thread_id:'demo'+i,positive_at:when(-i)
    }))};
}
