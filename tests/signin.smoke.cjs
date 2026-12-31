// Run after npm run build with node tests/signin.smoke.cjs. No requests leave the browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright-core');

const origin = 'https://carreer.johnvitor.com';
const authOrigin = 'https://obwktteidluebaksfhju.supabase.co';
const tokenHash = 'a'.repeat(64);
const email = 'owner@example.org';
const user = {id:'owner',email};
const tokens = {access_token:'example.token.test',refresh_token:'fake',expires_in:3600,token_type:'bearer'};

async function check(browser, flow) {
  const page = await browser.newPage({viewport:{width:flow==='code'?390:1280,height:820},serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  const requests = [], errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const req = route.request(), url = new URL(req.url());
    if(url.origin===origin){
      const path = url.pathname==='/'?'out/index.html':'out'+url.pathname;
      return route.fulfill(fs.existsSync(path)?{path}:{status:404});
    }
    if(req.method()==='GET' && url.pathname.startsWith('/rest/v1/'))return route.fulfill({json:[]});
    if(url.pathname==='/auth/v1/user')return route.fulfill({json:user});
    if(req.method()==='POST' && url.pathname.startsWith('/auth/v1/')){
      const body = req.postDataJSON();
      requests.push({url,body});
      if(url.pathname==='/auth/v1/otp')return route.fulfill({json:{}});
      if(url.pathname==='/auth/v1/verify' && body.token!=='01234567' && body.token_hash!==tokenHash){
        return route.fulfill({status:403,json:{error_code:'otp_expired',msg:'Token has expired or is invalid'}});
      }
      if(['/auth/v1/token','/auth/v1/verify'].includes(url.pathname))return route.fulfill({json:{...tokens,user}});
    }
    errors.push(req.method()+' '+url.pathname);
    return route.abort();
  });
  const click = name=>page.getByRole('button',{name,exact:true}).click();
  await page.goto(flow==='link'?origin+'/#'+new URLSearchParams({...tokens,type:'magiclink'}):origin);
  if(flow!=='link'){
    await page.getByLabel('Email address').fill(email);
    await click('Use email code or link');
    const code = page.getByLabel('One-time code or link');
    if(flow==='password'){
      await click('Use password');
      await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
      await click('Sign in');
    }else if(flow==='paste'){
      await click('I already have a code or link');
      const link = authOrigin+'/auth/v1/verify?'+new URLSearchParams({token:tokenHash,type:'magiclink',redirect_to:origin});
      for(const invalid of [link.replace(authOrigin,'https://wrong.example.org'),link.replace('type=magiclink','type=recovery')]){
        await code.fill(invalid);
        await click('Sign in');
        await page.locator('form').getByRole('alert').waitFor();
        assert.equal(requests.length,0);
      }
      await code.fill(link);
      await click('Sign in');
    }else{
      await click('I already have a code or link');
      await code.waitFor();
      assert.equal(requests.length,0);
      await click('Change email');
      await click('Send sign-in email');
      await code.waitFor();
      assert.equal(await code.getAttribute('autocomplete'),'one-time-code');
      if(process.env.SCREENSHOTS)await page.screenshot({path:'test-results/signin-code.png',animations:'disabled'});
      await code.fill('123');
      await click('Sign in');
      assert.equal(requests.length,1);
      await code.fill('111111');
      await click('Sign in');
      await page.getByText(/invalid|expired/i).waitFor();
      await click('Resend email');
      await page.getByRole('status').waitFor();
      assert.equal(await code.inputValue(),'');
      await code.fill('0123 4567');
      await code.press('Enter');
    }
  }
  await page.getByRole('button',{name:'Sign out'}).waitFor();
  assert.deepEqual(requests.map(({url})=>url.pathname),{
    link:[],paste:['/auth/v1/verify'],password:['/auth/v1/token'],code:['/auth/v1/otp','/auth/v1/verify','/auth/v1/otp','/auth/v1/verify']
  }[flow]);
  for(const {url,body} of requests){
    if(flow==='paste'){
      assert.equal(url.origin,authOrigin);
      assert.equal(body.type,'magiclink');
      assert.equal(body.token_hash,tokenHash);
      assert.equal(body.email,undefined);
      assert.equal(body.token,undefined);
    }else assert.equal(body.email,email);
    if(url.pathname==='/auth/v1/otp'){
      assert.equal(url.searchParams.get('redirect_to'),origin);
      assert.equal(body.create_user,false);
    }
  }
  if(flow==='password')assert.equal(requests[0].body.password,'synthetic-password');
  if(flow==='code')assert.deepEqual(requests.filter(r=>r.url.pathname==='/auth/v1/verify')
    .map(({body})=>[body.type,body.token]),[['email','111111'],['email','01234567']]);
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,channel:process.platform==='win32'?'msedge':undefined});
  try{for(const flow of ['link','password','code','paste'])await check(browser,flow);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
