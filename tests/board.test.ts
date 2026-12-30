import test from 'node:test';
import assert from 'node:assert/strict';
import {canShowSamples,entries,ordered,portalHealth,progress,pages,sessionState} from '../lib/board';
import {preview} from '../lib/preview';

test('unrated and zero remain distinct in Gather and sort after five',()=>{
  const b=preview();
  b.jobs[1].importance=null;
  const rows=entries(b,false,'','').Gather;
  assert.equal(entries(b,false,'','null').Gather.length,1);
  assert.equal(entries(b,false,'','0').Gather.length,1);
  assert.equal(ordered(rows,'Gather','importance',false)[0].job.importance,5);
  assert.equal(ordered(rows,'Gather','importance',true)[0].job.importance,0);
  assert.equal(ordered(rows,'Gather','importance',false).at(-1)?.job.importance,null);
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
  assert.ok(rows.Apply.some(r=>r.job.id===existing.application_id));
  assert.equal(entries(b,true,'','').Apply.length,1);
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

test('sample rows appear only on a successfully loaded empty tracker',()=>{
  const b=preview(),empty={jobs:[],actions:[],portals:b.portals};
  assert.ok(canShowSamples(empty,true));
  assert.equal(canShowSamples(empty,false),false);
  assert.equal(canShowSamples({...empty,jobs:b.jobs},true),false);
  assert.equal(canShowSamples({...empty,actions:b.actions},true),false);
  const rows=entries(b,false,'','');
  for(const lane of Object.values(rows))assert.ok(lane.length>=12);
});

test('Gather dates sort independently from the company and role columns',()=>{
  const rows=entries(preview(),false,'','').Gather;
  for(const key of ['company','position','created_at'] as const){
    const values=ordered(rows,'Gather',key,true).map(row=>row.job[key]);
    assert.deepEqual(values,[...values].sort((a,b)=>a.localeCompare(b)));
  }
});

test('loads the full six-month target beyond a single Supabase page',async()=>{
  const jobs=Array.from({length:1200},(_,i)=>i);
  assert.deepEqual(await pages(async(from,to)=>jobs.slice(from,to+1)),jobs);
});
