import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {supabase} from '../lib/supabase';
import {generateForApply,type ApplyRequest} from '../server/cv/apply';
import {Failure} from '../server/cv/profile';

async function run(){
  // Keep the ticket off the command line. Only the publishable client is used here.
  const request:ApplyRequest=JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,''));
  const {bytes,...receipt}=await generateForApply(request,async(input,output)=>{
    const {data,error}=await supabase.rpc('exchange_apply_cv',{
      p_job:input.application_id,p_ticket:input.ticket,p_locale:input.locale,
      p_version:output?.version??null,p_pdf:output?.bytes.toString('base64')??null
    });
    if(error||!data)throw new Failure(403,'cv_grant_expired_or_unavailable');
    return data;
  });
  const file=join(mkdtempSync(join(tmpdir(),'career-apply-')),'CV.pdf');
  writeFileSync(file,bytes,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({...receipt,file}));
}
run().catch(error=>{
  console.error(error instanceof Failure?error.message:'cv_generation_failed');
  process.exitCode=1;
});
