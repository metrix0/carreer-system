import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient,type SupabaseClientOptions} from '@supabase/supabase-js';
import {sendSignInEmail} from '../supabase/functions/send-sign-in-email/handler.js';

const origin='https://carreer.johnvitor.com';
const authUrl='https://auth.example.org';
const owner={id:'test-owner',email:'owner@example.org'};
const link=authUrl+'/auth/v1/verify?token=example&type=magiclink&redirect_to='+origin;

async function run({ready=true,allowed=true,match=true,accepted=true,source=origin}={}){
  const calls:Request[]=[],emails:Request[]=[];
  const env=new Map([['SUPABASE_URL',authUrl],['SUPABASE_SECRET_KEYS','{"default":"test-server"}']]);
  if(ready)env.set('RESEND_API_KEY','test-sender');
  const client=(url:string,key:string,options:SupabaseClientOptions<'public'>)=>createClient(url,key,{
    ...options,global:{fetch:async(input,init)=>{
      const request=new Request(input,init);
      calls.push(request);
      switch(new URL(request.url).pathname){
        case '/rest/v1/rpc/reserve_sign_in_email':return Response.json(allowed?owner:null);
        case '/auth/v1/admin/generate_link':return Response.json({
          ...owner,id:match?owner.id:'different',email_otp:'01234567',verification_type:'magiclink',
          hashed_token:'private-hash',action_link:link,
        });
        default:throw Error('Unexpected request');
      }
    }},
  });
  const request=new Request(authUrl+'/functions/v1/send-sign-in-email',{
    method:'POST',headers:{origin:source,'content-type':'application/json'},
    body:JSON.stringify({email:owner.email,redirectTo:'https://other.example.org',to:'other@example.org'}),
  });
  const response=await sendSignInEmail(request,env,client,(url:string,init:RequestInit)=>{
    emails.push(new Request(url,init));
    return Response.json({},{status:accepted?200:403});
  });
  return {response,calls,emails};
}

test('one message contains the exact code and link in both plain text and HTML',async()=>{
  const {response,calls,emails}=await run();
  assert.deepEqual(await response.json(),{delivery:'email'});
  assert.deepEqual(await calls[0].json(),{p_email:owner.email});
  assert.deepEqual(await calls[1].json(),{type:'magiclink',email:owner.email,redirectTo:origin});
  assert.equal(new URL(calls[1].url).searchParams.get('redirect_to'),origin);
  assert.equal(emails.length,1);
  assert.equal(emails[0].url,'https://api.resend.com/emails');
  const {to,html,text}=await emails[0].json();
  assert.deepEqual(to,[owner.email]);
  assert.ok(html.includes('>01234567<')&&html.includes('href="'+link.replaceAll('&','&amp;')+'"'));
  assert.ok(text.includes('01234567')&&text.includes(link));
  assert.doesNotMatch(html+text,/private-hash|test-server|other\.example/);
});

test('unconfigured sender uses native Supabase without generating a second token',async()=>{
  const {response,calls,emails}=await run({ready:false});
  assert.deepEqual(await response.json(),{delivery:'supabase'});
  assert.equal(calls.length+emails.length,0);
});

test('unlisted or throttled addresses receive no message or account details',async()=>{
  const {response,calls,emails}=await run({allowed:false});
  assert.deepEqual(await response.json(),{delivery:'email'});
  assert.equal(calls.length,1);
  assert.equal(emails.length,0);
});

test('reject cross-origin requests, mismatched identities and provider failures without leaking data',async()=>{
  for(const [options,count] of [[{source:'https://other.example.org'},0],[{match:false},0],[{accepted:false},1]] as const){
    const {response,emails}=await run(options);
    assert.equal(response.ok,false);
    assert.deepEqual(await response.json(),{delivery:'unavailable'});
    assert.equal(emails.length,count);
  }
});
