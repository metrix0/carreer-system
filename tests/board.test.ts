import test from 'node:test';
import assert from 'node:assert/strict';
import {entries,flaggedRows,ordered,portalHealth,progress,pages,sessionState} from '../lib/board';
import {preview} from './preview';

test('unrated and zero remain distinct in Gather and sort after five',()=>{
  const b=preview();
  b.jobs[1].importance=null;
  const rows=entries(b,false,'','').Jobs.filter(r=>!r.job.submission_verified);
  assert.equal(entries(b,false,'','null').Jobs.length,1);
  assert.equal(entries(b,false,'','0').Jobs.length,1);
  assert.equal(ordered(rows,'Jobs','importance',false)[0].job.importance,5);
  assert.equal(ordered(rows,'Jobs','importance',true)[0].job.importance,0);
  assert.equal(ordered(rows,'Jobs','importance',false).at(-1)?.job.importance,null);
});

test('positive threads stay grouped and do not replace submission history',()=>{
  const b=preview();
  const existing=b.actions[0];
  b.actions=b.actions.slice(0,3);
  b.actions.push({...existing,id:'new',gmail_thread_id:'new',url:'https://mail.google.com/mail/u/0/#all/new',positive_at:'2099-01-01T00:00:00Z',status:'completed'});
  b.actions[1].positive_at=null;
  b.actions[2].url='javascript:alert(1)';
  const rows=entries(b,false,'','');
  assert.equal(rows['Followed up'].length,1);
  assert.equal(rows['Followed up'][0].messages.length,2);
  assert.equal(rows['Followed up'][0].messages[0].id,'new');
  assert.ok(rows.Jobs.some(r=>r.job.id===existing.application_id));
  assert.equal(entries(b,true,'','').Jobs.length,1);
});

test('counts only dated submissions in the Sao Paulo calendar, including archived jobs',()=>{
  const base=preview().jobs[9];
  const data=['2026-12-01T02:59:59Z','2026-12-01T03:00:00Z','2026-07-01T02:59:59Z','2026-07-01T03:00:00Z',null].map((submitted_at,i)=>({...base,id:String(i),submitted_at,outcome:'closed' as const}));
  assert.deepEqual(progress([...data,{...base,submission_verified:false}],new Date('2026-12-19T11:30:00Z')),{month:1,six:3});
});

test('session checks expire, warnings persist until checked again',()=>{
  const p=preview().portals[0];
  const now=Date.parse(p.checked_at)+3600000;
  assert.equal(sessionState(p,now-1),'active');
  assert.equal(sessionState(p,now),'stale');
  assert.equal(sessionState({...p,state:'offline'},now),'offline');
});

test('one failed or stale portal triggers the warning even beyond the first four',()=>{
  const active=preview().portals[0], now=Date.parse(active.checked_at);
  const ok=Array.from({length:4},(_,i)=>({...active,portal:'OK'+i}));
  assert.equal(portalHealth(ok,false,now).warning,false);
  for(const state of ['login','offline','blocked'] as const){
    assert.equal(portalHealth([...ok,{...active,state}],false,now).warning,true);
  }
  assert.equal(portalHealth(ok,false,now+3600000).warning,true);
  assert.equal(portalHealth([],true).warning,true);
});

test('synthetic database jobs stay visible but never count toward submission totals',()=>{
  const b=preview();
  const row={...b.jobs[9],source_key:'synthetic:dashboard:v1:3',submitted_at:'2026-12-05T02:59:59Z'};
  assert.equal(entries({...b,jobs:[row]},false,'','').Jobs.length,1);
  assert.deepEqual(progress([row],new Date('2026-12-10T18:00:00Z')),{month:0,six:0});
});

test('Gather dates sort independently from the company and role columns',()=>{
  const rows=entries(preview(),false,'','').Jobs.filter(r=>!r.job.submission_verified);
  for(const key of ['company','position','created_at'] as const){
    const values=ordered(rows,'Jobs',key,true).map(row=>row.job[key]);
    assert.deepEqual(values,[...values].sort((a,b)=>a.localeCompare(b)));
  }
});

test('loads the full six-month target beyond a single Supabase page',async()=>{
  const jobs=Array.from({length:1200},(_,i)=>i);
  assert.deepEqual(await pages(async(from,to)=>jobs.slice(from,to+1)),jobs);
});


test('one job row persists across application and follow-up, with newest application at the end by default',()=>{
  const board=preview();
  const job=board.jobs[0];
  const before=entries(board,false,'','').Jobs;
  const gathered=job.created_at;
  const applied=new Date(Date.now()+1000).toISOString();
  Object.assign(job,{submission_verified:true,submitted_at:applied});
  const rows=entries(board,false,'','').Jobs;
  assert.equal(rows.length,before.length);
  const orderedJobs=ordered(rows,'Jobs',null,false);
  assert.equal(orderedJobs.at(-1)?.job.id,job.id);
  assert.equal(orderedJobs.at(-1)?.job.created_at,gathered);
  assert.equal(orderedJobs.at(-1)?.job.submitted_at,applied);
  for(const key of ['company','position','importance','date','created_at','portal'] as const){
    for(const asc of [true,false]){
      const list=ordered(rows,'Jobs',key,asc);
      const first=list.findIndex(row=>row.job.submission_verified);
      assert.ok(first>0);
      assert.ok(list.slice(first).every(row=>row.job.submission_verified));
    }
  }
});

test('a positive reply never removes the job or supplies a missing application date',()=>{
  const b=preview();
  b.actions[0].application_id=b.jobs[0].id;
  const rows=entries(b,false,'Linear','');
  assert.equal(rows.Jobs.length,1);
  assert.equal(rows['Followed up'].length,1);
  assert.equal(rows.Jobs[0].job.submitted_at,null);
});

test('Trash is separate from both job statuses, including linked follow-ups',()=>{
  const b=preview();
  b.jobs[9].in_trash=true;
  b.jobs[15].in_trash=true;
  for(const archive of [true,false]){
    const rows=entries(b,archive,'','');
    assert.ok(!rows.Jobs.some(x=>x.job.in_trash));
    assert.ok(!rows['Followed up'].some(x=>x.job.in_trash));
  }
  assert.equal(entries(b,false,'','',true).Jobs.length,2);
  assert.equal(entries(b,false,'Supabase','4',true)['Followed up'].length,1);
});

test('flags combine manual applications and pending actions only once per job',()=>{
  const b=preview();
  const t=b.actions[0];
  b.actions=[t,{...t,id:'second'},{...b.actions[1],status:'completed'},{...b.actions[2],notes:'[dismissed]'}];
  const rows=flaggedRows(entries(b,false,'',''));
  assert.deepEqual(rows.Jobs.map(x=>x.job.company),['Linear','Supabase','Webflow']);
  assert.equal(rows['Followed up'].length,1);
  assert.equal(flaggedRows(entries(b,false,'','5')).Jobs.length,2);
});
