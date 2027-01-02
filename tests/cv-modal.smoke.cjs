// Run after a static build. All network access is intercepted in an isolated browser.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const stamp = '2026-04-19T10:00:00Z';
const profile = {
  updated_at:stamp, revision:'synthetic', source:{
    candidate:'Alex Rivera', contact:{portfolio:'https://portfolio.example.org', recruitment_email:'alex@example.org'}, background:{summary:['I build accessible web applications.','Other achievement.'],headline:['Engineer','Applied AI']},
    employment_history:[{role:'Engineer',start_date:'2026',responsibilities:['Built accessible forms.']}],
    projects:[{name:'Trip planner',description:'I designed a trip planner for cyclists.'}],
    education_history:[{course:'Computer Science',start_date:'2023'}],
    skills:[{label:'Frontend',items:['CSS','React'],limits:{cv:2}},{label:'Programming',items:['TypeScript'],limits:{cv:1}}],
    cv_usage:{limits:{cv:{summary:2,headline:2,employment_history:1,education_history:1,projects:1}}}
  }
};
const job = { id:'11111111-1111-4111-8111-111111111111',source_key:'example', company:'Northline',
  position:'Frontend Developer', importance:5, requirements:'React and CSS', outcome:'active', stage:'discovered',
  updated_at:stamp,created_at:stamp,source_url:'https://jobs.example.org/',portal:'Example',responsible:'Candidate' };
const origin = 'https://dashboard.example.org';
const session = {access_token:'example.token.test',refresh_token:'fake',user:{id:'owner'},
  expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'};

async function check(browser, width) {
  const ctx = await browser.newContext({viewport:{width,height:820},serviceWorkers:'block',reducedMotion:'reduce'});
  const page = await ctx.newPage();
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  await ctx.route('**/*', async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin===origin) {
      const path=url.pathname==='/'?'out/index.html':'out'+url.pathname;
      if(!fs.existsSync(path))return route.fulfill({status:404});
      return route.fulfill({path,headers:{'x-frame-options':'DENY','x-content-type-options':'nosniff'}});
    }
    const table=url.pathname.replace('/rest/v1/','');
    if(table==='rpc/get_cv_source')return route.fulfill({json:profile});
    if(table==='rpc/get_follow_up_scan')return route.fulfill({body:width===1360?JSON.stringify(stamp):'null',contentType:'application/json'});
    if(req.method()==='GET'){
      if(table==='applications' && url.searchParams.has('id'))return route.fulfill({json:[{description:'Build interfaces for passengers.'}]});
      if(['applications','dashboard_jobs'].includes(table))return route.fulfill({json:[job]});
      if(['portal_sessions','tasks','application_cvs'].includes(table))return route.fulfill({json:[]});
    }
    errors.push(req.method()+' '+url.pathname);
    return route.abort();
  });
  await page.addInitScript(token=>{
    if(window===window.top)localStorage.setItem('sb-obwktteidluebaksfhju-auth-token',JSON.stringify(token));
  },session);
  await page.goto(origin);
  const replies=page.getByRole('region',{name:'Followed up'});
  if(width===1360) {
    await replies.getByText('Gmail checked through').waitFor();
    assert.equal(await replies.locator('time').getAttribute('datetime'),stamp);
  } else {
    await replies.getByText('No Gmail scan recorded yet.').waitFor();
  }
  await page.getByRole('button',{name:'Generate CV'}).click();
  const modal=page.getByRole('dialog');
  const byLabel = label=>modal.getByLabel(label).first();
  const plain = async()=>{
    assert.equal(await modal.getByRole('button',{name:'CV only'}).getAttribute('aria-pressed'),'true');
    assert.equal(await byLabel('Saved job').count(),0);
    await modal.getByRole('button',{name:'Preview CV'}).click();
    await modal.getByText('2 pages').waitFor();
    const frame=page.frames().find(f=>f!==page.mainFrame());
    assert.equal(await frame.locator('#cover').count(),0);
    assert.match(await frame.locator('[data-page="1"] header h1').evaluate(el => getComputedStyle(el).fontFamily), /CV Syne/);
    assert.equal(await frame.evaluate(() =>
      Array.from(document.fonts).some(font => font.family.includes('CV Poppins') && font.status === 'loaded')
    ),true);
    assert.match(await frame.locator('[data-page="2"]').innerText(),/CSS, React/);
    await modal.getByRole('button',{name:'Edit',exact:true}).click();
  };
  await modal.getByText('Your saved CV, in its original order.').waitFor();
  await page.screenshot({path:'test-results/cv-default-'+width+'.png', animations:'disabled'});
  await plain();
  await modal.getByRole('button',{name:'CV + cover letter'}).click();
  await byLabel('Skill badges').waitFor();
  await byLabel('Company').fill('Manual job');
  await byLabel('Saved job').selectOption(job.id);
  await page.waitForFunction(()=>document.querySelector('dialog textarea').value==='Build interfaces for passengers.');
  assert.equal(await byLabel('Company').inputValue(),'Northline');
  assert.equal(await byLabel('Position').inputValue(),'Frontend Developer');
  assert.equal(await byLabel('Skill badges').inputValue(),'');
  await byLabel('Skill badges').selectOption('React');
  await byLabel('Supporting examples').selectOption('profile.projects.0.description');
  await byLabel('Opening').selectOption('1');
  await modal.locator('summary').click();
  await byLabel('Skills').selectOption('React');
  await modal.locator('summary').click();
  await modal.locator('form > div').first().evaluate(el=>el.scrollTop=0);
  assert.equal(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.screenshot({path:'test-results/cv-modal-'+width+'.png'});
  const preview=async()=>{
    await modal.getByRole('button',{name:'Preview CV'}).click();
    await modal.getByText('3 pages').waitFor();
    const frame=page.frames().find(f=>f!==page.mainFrame());
    await frame.evaluate(()=>{window.print=()=>{window.printed=true;};});
    await modal.getByRole('button',{name:'Print / Save PDF'}).click();
    assert.equal(await frame.evaluate(()=>window.printed),true);
    const banner = frame.locator('#cover header');
    assert.equal(await banner.count(),1);
    assert.equal(await banner.evaluate(header => {
      const box = header.getBoundingClientRect();
      const letter = header.parentElement.getBoundingClientRect();
      const link = header.querySelector('a[href="https://portfolio.example.org/"]').getBoundingClientRect();
      return box.height < 100 && Math.abs(box.left + box.right - letter.left - letter.right) < 1
        && box.right - link.right < 20 && box.bottom - link.bottom < 18;
    }),true);
    assert.equal(await frame.locator('#cover h1').textContent(),'Cover letter');
    const cvLink=frame.getByRole('link',{name:'CV',exact:true});
    assert.equal(await cvLink.getAttribute('href'),'about:srcdoc#cv-start');
    assert.equal(await frame.locator('#cv-start [data-page="1"]').count(),1);
    assert.match(await frame.locator('#cover h1').evaluate(el => getComputedStyle(el).fontFamily), /CV Syne/);
    assert.match(await frame.locator('[data-page="2"]').innerText(), /React, CSS/);
    return frame.locator('#cover').innerText();
  };
  const letter=await preview();
  assert.match(letter,/Northline/);
  assert.match(letter,/express my interest/);
  assert.match(letter,/trip planner for cyclists/);
  assert.match(letter,/Job posting excerpt/i);
  assert.match(letter,/Build interfaces for passengers\./);
  const cvFrame=page.frames().find(f=>f!==page.mainFrame());
  await cvFrame.getByRole('link',{name:'CV',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('dialog iframe')?.contentWindow?.location.hash==='#cv-start');
  await page.screenshot({path:'test-results/cv-preview-'+width+'.png'});
  await modal.getByRole('button',{name:'Edit',exact:true}).click();
  await byLabel('Saved job').selectOption('');
  assert.equal(await byLabel('Company').inputValue(),'Manual job');
  await byLabel('Position').fill('Developer');
  await byLabel('Write my own letter').check();
  await byLabel('Letter body').fill('My own introduction.\n\nAn example of my work.');
  const manual=await preview();
  assert.match(manual,/My own introduction/);
  assert.doesNotMatch(manual,/Northline|express my interest/);
  await modal.getByRole('button',{name:'Edit',exact:true}).click();
  await modal.getByRole('button',{name:'CV only'}).click();
  await plain();
  await modal.getByRole('button',{name:'Close dialog'}).click();
  await modal.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  await ctx.close();
}
(async()=>{
  fs.mkdirSync('test-results',{recursive:true});
  const browser=await chromium.launch({headless:true,channel:process.env.CV_BROWSER_CHANNEL || (process.platform==='win32'?'msedge':undefined)});
  try{for(const width of [1360,390])await check(browser,width);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
