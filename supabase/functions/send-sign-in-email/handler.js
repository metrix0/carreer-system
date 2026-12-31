const origin='https://carreer.johnvitor.com';
const headers={
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods':'POST, GET, OPTIONS',
  'Cache-Control':'no-store',
};
const reply=(delivery,status=200)=>Response.json({delivery},{headers,status});

// Public before sign-in. Only the database may choose a recipient. Return
// identical responses for accepted, unknown and throttled addresses.
export async function sendSignInEmail(request,env,createClient,send){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  const apiKey=env.get('RESEND_API_KEY');
  if(request.method==='GET')return reply(apiKey?'email':'supabase');
  if(request.method!=='POST'||request.headers.get('origin')!==origin)return reply('unavailable',403);
  if(!apiKey)return reply('supabase');
  if(!request.headers.get('content-type')?.includes('application/json')||
     Number(request.headers.get('content-length'))>1024)return reply('unavailable',400);
  const body=await request.json().catch(()=>null);
  const email=typeof body?.email==='string'?body.email.trim():'';
  if(!email||email.length>254||!email.includes('@'))return reply('unavailable',400);

  try{
    const url=env.get('SUPABASE_URL');
    const key=JSON.parse(env.get('SUPABASE_SECRET_KEYS')||'{}').default||env.get('SUPABASE_SERVICE_ROLE_KEY');
    const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data:owner,error}=await client.rpc('reserve_sign_in_email',{p_email:email});
    if(error)return reply('unavailable',503);
    if(!owner)return reply('email');
    if(!owner.id||owner.email?.toLowerCase()!==email.toLowerCase())return reply('unavailable',503);

    const result=await client.auth.admin.generateLink({
      type:'magiclink',email:owner.email,options:{redirectTo:origin},
    });
    const {user,properties}=result.data;
    if(result.error||user?.id!==owner.id||user.email!==owner.email||
       properties?.verification_type!=='magiclink')return reply('unavailable',502);
    const {email_otp:code,action_link:link}=properties;
    const target=new URL(link);
    if(typeof code!=='string'||!/^\d{6,10}$/.test(code)||target.origin!==new URL(url).origin||
       target.pathname!=='/auth/v1/verify'||new URL(target.searchParams.get('redirect_to')).origin!==origin)
      return reply('unavailable',502);

    const href=target.href.replaceAll('&','&amp;').replaceAll('"','&quot;');
    const response=await send('https://api.resend.com/emails',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({
        from:env.get('RESEND_FROM')||'Career Radar <onboarding@resend.dev>',
        to:[owner.email],subject:'Sign in to Career Radar',
        text:`Your one-time sign-in code is ${code}.\n\nOr sign in with this link\n${target.href}\n\nUse either option once. Never share your code or link.`,
        html:`<h2>Sign in to Career Radar</h2><p>Your one-time sign-in code</p>
          <p style="font-size:26px;font-weight:bold;letter-spacing:3px">${code}</p>
          <p>Or <a href="${href}">sign in with this link</a>.</p>
          <p>Use either option once. Never share your code or link.</p>`,
      }),
    });
    return response.ok?reply('email'):reply('unavailable',502);
  }catch{
    // Provider errors may contain sensitive values. Keep them out of logs and responses.
    return reply('unavailable',503);
  }
}
