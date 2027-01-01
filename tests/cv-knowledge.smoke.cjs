// Run after npm run build; intercept every request, using only synthetic records.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='https://dashboard.example.org';
const stamp='2027-01-01T12:00:00Z';
const session={access_token:'example.token.test',refresh_token:'fake',user:{id:'owner'},expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'};
const knowledge={location:{city:'Example City',state:'XX',country:'Brazil'},candidate:'Synthetic Candidate',background:{en:'Original summary\n**Bold impact** and *emphasis*\n\n- First item\n- [Safe link](https://example.org)',headline:'Engineer'},education_history:[{course:'Computer science',institution:'Example University',period:'2023–2027'}],skills:{frontend:['React','CSS']},employment_history:[{role:'Engineer',employer:'Example Company',period:'2026–present',responsibilities:['Delivered apps'],stack:['Next.js'],integrations:['Example API']}],projects:[{name:'Demo project',description:'Example product',stack:['React'],responsibilities:['Led implementation']}],source_documents:{cv_en:{url:'https://example.org/cv.pdf',text:'Historical CV text'}},eligibility:{remote:true},compensation:{targets_gross_monthly:{clt_brl:[5000,7000]},undisclosed_salary:'Allowed'}};
async function check(browser,width){
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];let current=structuredClone(knowledge),revision="one";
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
    if(rpc==='get_cv_source')return route.fulfill({json:{source:current,revision,updated_at:stamp}});
    if(rpc==='get_candidate_knowledge')return route.fulfill({json:{updated_at:stamp,knowledge:current,identity:{secret:'Private identity'},identity_updated_at:null}});
    if(rpc==='save_cv_source'){
      const payload=request.postDataJSON();
      assert.equal(payload.p_expected,revision);
      assert.deepEqual(payload.p_changes.background,{en:'New synthetic CV summary',headline:'Engineer'});
      current={...current,...payload.p_changes};revision='two';
      return route.fulfill({json:{source:current,revision,updated_at:stamp}});
    }
    if(rpc==='save_knowledge_field'){
      const payload=request.postDataJSON();
      assert.equal(payload.p_key,'background');
      current.background=payload.p_replacement[0];revision='three';
      return route.fulfill({json:{updated_at:stamp,knowledge:current,identity:{},identity_updated_at:null}});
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
  const card=page.locator('.k-card').filter({has:page.getByRole('button',{name:'Edit Professional summary'})});
  assert.equal(await card.locator('details').evaluate(el=>el.open),true);
  await card.getByText(/Original summary/).waitFor();
  assert.equal(await card.locator('.k-markdown strong').textContent(),'Bold impact');
  assert.equal(await card.locator('.k-markdown em').textContent(),'emphasis');
  assert.equal(await card.locator('.k-markdown li').count(),2);
  assert.equal(await card.getByRole('link',{name:'Safe link'}).getAttribute('href'),'https://example.org');
  assert.equal(await card.locator('.k-markdown img, .k-markdown a[href^="javascript:"]').count(),0);
  assert.equal(await card.getByText('CV',{exact:true}).count(),3);
  assert.equal(await card.getByText('Website',{exact:true}).count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.getByText('CV profile & wording').count(),0);
  assert.equal(await page.getByRole('button',{name:'Edit Headline'}).count(),0);
  assert.equal(await page.getByText('Synthetic Candidate',{exact:true}).count(),1);
  const location=page.locator('.k-card').filter({has:page.getByRole('button',{name:'Edit Location'})});
  assert.equal(await location.locator('dt .k-website-badge').count(),3);
  await page.screenshot({path:'test-results/knowledge-cv-'+width+'.png'});
  await page.getByRole('button',{name:/^Work & skills/}).click();
  for(const name of ['Edit Employment history','Edit Skills','Edit Projects']){
    const entry=page.locator('.k-card').filter({has:page.getByRole('button',{name})});
    assert.equal(await entry.locator('summary').getByText('CV',{exact:true}).count(),1);
    assert.equal(await entry.locator('details').first().evaluate(el=>el.open),true);
  }
  assert.equal(await page.locator('.k-record .k-website-badge').count(),0);
  assert.equal(await page.locator('.k-tags .k-website-badge').count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('heading',{name:'Example Company CV'}).waitFor();
  await page.getByText('Delivered apps',{exact:true}).waitFor();
  await page.getByText('Example API',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'Demo project CV'}).waitFor();
  await page.screenshot({path:'test-results/knowledge-work-'+width+'.png'});
  await page.getByRole('button',{name:/^Education/}).click();
  await page.getByRole('heading',{name:'Computer science CV'}).waitFor();
  await page.getByRole('button',{name:/^Sources/}).click();
  await page.getByText('View original document text').waitFor();
  assert.equal(await page.getByText('Historical CV text',{exact:true}).isVisible(),false);
  await page.getByRole('link',{name:'CV editor'}).click();
  const editor=page.getByRole('complementary',{name:'Edit CV'});
  const name=editor.getByRole('textbox',{name:'Name',exact:true});
  await name.waitFor();
  assert.equal(await name.locator('..').getByText('From Knowledge',{exact:true}).count(),1);
  assert.equal(await name.getAttribute('aria-describedby'),'cv-knowledge-source');
  assert.equal(await editor.getByRole('textbox',{name:'Footer label',exact:true}).getAttribute('aria-describedby'),null);
  assert.equal(await editor.getByRole('textbox',{name:'Phone',exact:true}).getAttribute('aria-describedby'),null);
  assert.equal(await editor.getByRole('textbox',{name:'Frontend skill 1',exact:true}).locator('..').locator('[data-knowledge-source]').count(),1);
  assert.equal(await page.locator('#cv-summary').locator('..').getByText('From Knowledge',{exact:true}).count(),1);
  await editor.locator('summary').filter({hasText:'Experience'}).click();
  const job=editor.locator('[data-item="job"]').first();
  assert.equal(await job.getByRole('textbox',{name:'Role',exact:true}).getAttribute('aria-describedby'),'cv-knowledge-source');
  assert.equal(await job.getByText('Highlights',{exact:false}).locator('[data-knowledge-source]').count(),1);
  await editor.getByRole('button',{name:'Add job',exact:true}).click();
  assert.equal(await editor.locator('[data-item="job"]').last().locator('[data-knowledge-source]').count(),0);
  await editor.getByRole('button',{name:'Remove job 2',exact:true}).click();
  await page.screenshot({path:'test-results/cv-knowledge-sources-'+width+'.png'});
  await page.locator('#cv-summary').fill('New synthetic CV summary');
  await page.getByRole('button',{name:'Save content'}).click();
  await page.getByText('Saved to Knowledge.').waitFor();
  assert.equal(current.background.en,'New synthetic CV summary');
  await page.reload();
  await page.locator('#cv-summary').waitFor();
  assert.equal(await page.locator('#cv-summary').inputValue(),'New synthetic CV summary');
  await page.getByRole('button',{name:'PT',exact:true}).click();
  assert.equal(await page.locator('#cv-summary').inputValue(),'New synthetic CV summary');
  assert.equal(await page.locator('#cv-summary').locator('..').getByText('Do Knowledge',{exact:true}).count(),1);
  await page.getByRole('button',{name:'EN',exact:true}).click();
  await page.screenshot({path:'test-results/cv-save-'+width+'.png'});
  await page.goto(origin+'/knowledge');
  await page.getByRole('searchbox').fill('New synthetic CV summary');
  await page.locator('.k-card').getByText('New synthetic CV summary',{exact:true}).waitFor();
  assert.equal(await page.locator('.k-card').count(),1);
  await page.getByRole('button',{name:'Edit Professional summary'}).click();
  await page.getByRole('textbox',{name:'Summary',exact:true}).fill('Knowledge edited summary');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByText('Professional summary saved.').waitFor();
  await page.getByRole('link',{name:'CV editor'}).click();
  await page.locator('#cv-summary').waitFor();
  assert.equal(await page.locator('#cv-summary').inputValue(),'Knowledge edited summary');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  await context.close();
}
(async()=>{fs.mkdirSync('test-results',{recursive:true});for(const width of [1280,390]){const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':'/usr/bin/chromium'),args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});try{await check(browser,width);console.log('CV Knowledge smoke passed at '+width+'px');}finally{await browser.close();}}})().catch(e=>{console.error(e);process.exitCode=1});

