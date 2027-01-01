// Run after npm run build. All data and requests are synthetic.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='https://dashboard.example.org';
const stamp='2027-01-01T12:00:00Z';
const session={access_token:'example.token.test',refresh_token:'fake',user:{id:'owner'},expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'};
const caps={employment_history:1,education_history:1,projects:0,summary:1,headline:1};
const knowledge={candidate:'Synthetic Candidate',background:{summary:['Synthetic summary'],headline:['Engineer']},skills:[{label:'Frontend',items:['React','CSS'],limits:{cv:1,website:1}}],employment_history:[{role:'Engineer',employer:'First Company',start_date:'2026',responsibilities:['First achievement']},{role:'Developer',employer:'Second Company',start_date:'2025',responsibilities:['Second achievement']}],education_history:[{course:'Computer science',institution:'Example University',start_date:'2023',end_date:'2027'}],cv_usage:{limits:{cv:caps,website:{...caps,employment_history:2}},translations:{},show_grade:false}};
async function check(browser,width){
 const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
 const page=await context.newPage();page.setDefaultTimeout(7000);
 let current=structuredClone(knowledge),revision='one';const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin){
    let path='out'+(url.pathname==='/'?'/index.html':url.pathname);
    if(!fs.existsSync(path)||fs.statSync(path).isDirectory())path+='.html';
    return fs.existsSync(path)?route.fulfill({path}):route.fulfill({status:404});
  }
  const rpc=url.pathname.split('/').pop();
  if(rpc==='get_cv_source')return route.fulfill({json:{source:current,revision,updated_at:stamp}});
  if(rpc==='get_candidate_knowledge')return route.fulfill({json:{updated_at:stamp,knowledge:current,identity:{},identity_updated_at:null}});
  if(rpc==='save_knowledge_field'){
    const payload=request.postDataJSON();
    assert.equal(payload.p_key,'employment_history');assert.deepEqual(payload.p_expected,[current.employment_history]);
    current={...current,employment_history:payload.p_replacement[0]};revision='two';
    return route.fulfill({json:{updated_at:stamp,knowledge:current,identity:{},identity_updated_at:null}});
  }
  if(rpc==='save_cv_source')throw Error('Unexpected independent CV write');
  return route.abort();
 });
 await page.addInitScript(s=>localStorage.setItem('sb-obwktteidluebaksfhju-auth-token',JSON.stringify(s)),session);
 await page.goto(origin+'/knowledge');
 await page.getByRole('button',{name:/^Work & skills/}).click();
 await page.getByRole('button',{name:'Edit CV & website limits'}).waitFor();
 const jobs=page.locator('.k-card').filter({has:page.getByRole('button',{name:'Edit Employment history'})});
 assert.equal(await jobs.getByText('CV',{exact:true}).count()>0,true);
 await page.getByRole('button',{name:'Edit Employment history'}).click();
 await page.getByRole('button',{name:'Move Item 2 up',exact:true}).first().click();
 await page.getByRole('button',{name:'Save changes'}).click();
 await page.getByText('Employment history saved.').waitFor();
 assert.equal(current.employment_history[0].employer,'Second Company');
 await page.screenshot({path:'test-results/knowledge-order-'+width+'.png'});
 await page.getByRole('link',{name:'CV editor'}).click();
 await page.getByText('The CV reads Knowledge directly, in its order and up to the configured limits.').waitFor();
 assert.equal(await page.getByRole('textbox',{name:'Footer label'}).count(),1);
 if(width<700)await page.getByRole('button',{name:'Preview',exact:true}).click();
 await page.getByText(/Second Company/).first().waitFor();
 assert.equal(await page.getByText(/First Company/).count(),0);
 assert.equal(await page.getByRole('button',{name:'Save content'}).count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'test-results/cv-order-'+width+'.png'});
 await context.close();
}
(async()=>{fs.mkdirSync('test-results',{recursive:true});for(const width of [1280,390]){const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});try{await check(browser,width);}finally{await browser.close();}}console.log('Knowledge order and CV projection validated on desktop and mobile');})().catch(e=>{console.error(e);process.exitCode=1});
