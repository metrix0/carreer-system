import test from 'node:test';
import assert from 'node:assert/strict';
import {generateForApply,type ApplyRequest,type Inputs} from '../server/cv/apply';

const id='11111111-1111-4111-8111-111111111111';
const updated_at='2026-03-11T00:00:00Z';
const profile={version:1,updated_at,name:'Example',skills:['CSS','React'],projects:[],experience:[]};
const payload:Inputs={
  job:{id,updated_at,importance:5,company:'Sample',position:'Developer',description:'Build apps',requirements:'React'},
  profile,editor:{...profile,groups:{frontend:['CSS','React']}}
};
const request:ApplyRequest={
  application_id:id,ticket:'a'.repeat(64),locale:'en',
  customization:{skill_order:['React'],skill_badges:['React'],project_order:[],experience_order:[],achievement_order:[],
    cover_letter:{opening:0,evidence:[],closing:0}}
};

test('the Apply API stores the exact customized PDF before returning its owner link',async()=>{
  for(const importance of [4,5]){
    let stored:Buffer|undefined;
    const version=await generateForApply(request,async(_,output)=>{
      if(!output)return {...payload,job:{...payload.job,importance}};
      stored=output.bytes;
      return {version_id:output.version};
    },async input=>{
      assert.equal(input.cover,undefined);
      assert.equal(input.draft.groups[0].items[0],'React');
      return Buffer.from('%PDF-1.4 test %%EOF');
    });
    assert.deepEqual(version.bytes,stored);
    assert.equal(version.reviewUrl,'https://carreer.johnvitor.com/review-cv?id='+version.version);
    assert.ok(!version.reviewUrl.includes(request.ticket));
  }
});

test('claim expiry after render fails closed and never returns a review link',async()=>{
  let rendered=false,writes=0;
  await assert.rejects(generateForApply(request,async(_,output)=>{
    if(output)writes++;
    if(rendered)throw Error('expired');
    return payload;
  },async()=>{rendered=true;return Buffer.from('%PDF-1.4 test %%EOF');}),/customization_unavailable/);
  assert.equal(rendered,true);
  assert.equal(writes,0);
});
