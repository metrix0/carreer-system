import {randomUUID} from 'node:crypto';
import {renderPdf} from './pdf';
import {createApi} from './api';
import {Failure,type Locale} from './profile';
import type {Job,Customization} from './content';

export type ApplyRequest={application_id:string;locale:Locale;ticket:string;include_cover?:boolean;customization:Customization};
export type Inputs={job:Job;profile:{updated_at:string};editor:unknown};
export type Exchange=(request:ApplyRequest,output?:{version:string;bytes:Buffer})=>Promise<Inputs|{version_id:string}>;

// Invoke the same request handler as the owner API. No owner session or network listener.
export async function generateForApply(request:ApplyRequest,exchange:Exchange,render:typeof renderPdf=renderPdf){
  const {application_id:id,ticket,locale,customization}=request;
  if(!/^[a-f0-9]{64}$/.test(ticket)||!id||!customization)throw new Failure(400,'invalid_apply_request');
  async function read(){
    const data=await exchange(request);
    if(!('job' in data)||data.job.id!==id||data.job.importance==null)throw new Failure(403,'cv_grant_denied');
    return data;
  }
  const initial=await read();
  const key=randomUUID();
  const api=createApi(':memory:',{
    render:input=>render(request.include_cover===true?input:{draft:input.draft,locale:input.locale}),
    authenticate:async token=>{
      if(token!==ticket)throw new Failure(401,'invalid_ticket');
      let snapshot=initial;
      return {
        owner:'apply/'+id,
        async getJob(jobId){
          if(jobId!==id)return null;
          snapshot=await read();
          return snapshot.job;
        },
        async getProfile(){return snapshot.profile;},
        async getEditor(){return snapshot.editor;}
      };
    }
  });
  try{
    const body=JSON.stringify({application_id:id,locale,customization,
      job_revision:initial.job.updated_at,profile_revision:initial.profile.updated_at});
    async function send(accept:string){
      const response=await api.handle(new Request('http://localhost/v1/cv/customize',{
        method:'POST',headers:{Authorization:'Bearer '+ticket,'Idempotency-Key':key,'Content-Type':'application/json',Accept:accept},body
      }));
      if(!response.ok)throw new Failure(response.status,(await response.json()).error);
      return response;
    }
    const plan=await (await send('application/json')).json();
    const pdf=await send('application/pdf');
    const version=pdf.headers.get('X-CV-Version');
    if(!version||version!==plan.version_id)throw new Failure(409,'version_mismatch');
    const bytes=Buffer.from(await pdf.arrayBuffer());
    if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Failure(502,'invalid_pdf');
    const result=await exchange(request,{version,bytes});
    if(!('version_id' in result)||result.version_id!==version)throw new Failure(409,'cv_not_saved');
    return {bytes,version,reviewUrl:'https://carreer.johnvitor.com/review-cv?id='+version,
      questions:request.include_cover===true?plan.questions as string[]:[],warnings:plan.warnings as string[]};
  }finally{api.close();}
}
