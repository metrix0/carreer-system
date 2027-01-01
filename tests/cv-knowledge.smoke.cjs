// Run after npm run build; intercept every request, using only synthetic records.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='https://dashboard.example.org';
const stamp='2027-01-01T12:00:00Z';
const session={access_token:'example.token.test',refresh_token:'fake',user:{id:'owner'},expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'};
const profile={version:1,updated_at:stamp,name:'Synthetic Candidate',summary:'Original summary',headline:'Engineer',pt:{summary:'Resumo original'},
  education:[{course:'Computer science',institution:'Example University',period:'2023–2027'}],
  groups:{frontend:['React','CSS']},experience:[{role:'Developer',employer:'Example',responsibilities:['Built tools']}],
  projects:[{name:'Synthetic project'}]};
const knowledge={candidate:'Synthetic Candidate',education_history:[{course:'Computer science',institution:'Example University',period:'2023–2027'}],skills:{frontend:['React','CSS']},eligibility:{remote:true},compensation:{targets_gross_monthly:{clt_brl:[5000,7000]},undisclosed_salary:'Allowed'}};
async function check(browser,width){
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];let expected=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin){
      let path='out'+(url.pathname==='/'?'/index.html':url.pathname);
      if(!fs.existsSync(path)||fs.statSync(path).isDirectory())path+='.html';
      if(!fs.existsSync(path))return route.fulfill({status:404});
      return route.fulfill({path});
    }
    const rpc=url.pathname.split('/').pop();
    if(rpc==='get_cv_knowledge')return route.fulfill({json:{...profile,cv_override_expected:expected}});
    if(rpc==='get_candidate_knowledge')return route.fulfill({json:{updated_at:stamp,knowledge:{...knowledge,...(expected.length?{cv_overrides:expected[0]}:{})},identity:{secret:'Private identity'},identity_updated_at:null}});
    if(rpc==='save_cv_knowledge'){
      const payload=request.postDataJSON();
      assert.deepEqual(payload.p_expected,expected);
      assert.deepEqual(payload.p_overrides,{en:{summary:'New synthetic CV summary'}});
      expected=[payload.p_overrides];
      return route.fulfill({json:{...profile,cv_override_expected:expected}});
    }
    return route.abort();
  });
  await page.addInitScript(s=>localStorage.setItem('sb-obwktteidluebaksfhju-auth-token',JSON.stringify(s)),session);
  await page.goto(origin+'/knowledge');
  await page.getByText('Salary targets',{exact:true}).waitFor();
  assert.equal(await page.getByText('CV qualification evidence').count(),0);
  await page.getByText('R$ 5,000–7,000',{exact:true}).waitFor();
  await page.screenshot({path:'test-results/knowledge-preferences-'+width+'.png'});
  await page.getByRole('button',{name:/^Profile/}).click();
  const card=page.locator('.k-cv-card').filter({hasText:'CV profile & wording'});
  await card.getByText('Original summary',{exact:true}).waitFor();
  assert.equal(await card.getByText('CV',{exact:true}).count(),1);
  assert.equal(await card.getByText('Synthetic Candidate',{exact:true}).count(),0);
  assert.equal(await page.getByText('Synthetic Candidate',{exact:true}).count(),1);
  assert.equal(await page.getByText('Private identity',{exact:true}).count(),1); // category only
  await page.screenshot({path:'test-results/knowledge-cv-'+width+'.png'});
  await card.getByRole('link',{name:'Edit CV'}).click();
  await page.locator('#cv-summary').fill('New synthetic CV summary');
  await page.getByRole('button',{name:'Save content'}).click();
  await page.getByText('Saved to Knowledge.').waitFor();
  assert.deepEqual(expected,[{en:{summary:'New synthetic CV summary'}}]);
  await page.reload();
  await page.locator('#cv-summary').waitFor();
  assert.equal(await page.locator('#cv-summary').inputValue(),'New synthetic CV summary');
  await page.getByRole('button',{name:'PT',exact:true}).click();
  assert.equal(await page.locator('#cv-summary').inputValue(),'Resumo original');
  await page.getByRole('button',{name:'EN',exact:true}).click();
  await page.screenshot({path:'test-results/cv-save-'+width+'.png'});
  await page.goto(origin+'/knowledge');
  await page.getByRole('searchbox').fill('New synthetic CV summary');
  await page.locator('.k-cv-card').getByText('New synthetic CV summary',{exact:true}).waitFor();
  assert.equal(await page.locator('.k-cv-card').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  await context.close();
}
(async()=>{fs.mkdirSync('test-results',{recursive:true});const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});try{for(const width of [1280,390])await check(browser,width);console.log('CV knowledge smoke passed at desktop and mobile widths');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
