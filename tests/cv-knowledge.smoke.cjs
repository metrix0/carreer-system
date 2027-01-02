// Run after npm run build. All data and requests are synthetic.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='https://dashboard.example.org';
const stamp='2027-01-01T12:00:00Z';
const session={access_token:'example.token.test',refresh_token:'fake',user:{id:'owner'},expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'};
const caps={employment_history:1,education_history:1,projects:1,summary:3,headline:2};
const knowledge={candidate:'João da Silva Almeida',contact:{recruitment_email:'candidate@example.org',portfolio:'https://portfolio.example.org'},location:{country:'Brazil'},background:{summary:['First **summary**','Second summary\ncontinuation','Third summary','Unpublished summary'],headline:['Software Engineer | Designer','Full-Stack & Applied AI','Unpublished headline']},skills:[{label:'Frontend',items:['React','CSS'],limits:{cv:1,website:1}},{label:'Tools & infrastructure',items:Array.from({length:30},(_,i)=>'Infrastructure tool '+(i+1)),limits:{cv:18,website:18}},{label:'Web design & creative tools',items:Array.from({length:17},(_,i)=>'Design tool '+(i+1)),limits:{cv:17,website:17}}],employment_history:[{role:'Engineer',employer:'First Company',start_date:'2026',responsibilities:['First achievement']},{role:'Developer',employer:'Second Company',start_date:'2025',responsibilities:['Second achievement\ncontinuation','Another achievement, with punctuation']}],projects:[{name:'Synthetic Project',description:'Example',responsibilities:['Project achievement'],stack:['First, second','Third']}],education_history:[{course:'Computer science',institution:'Example University',start_date:'2023',end_date:'2027'}],cv_usage:{limits:{cv:caps,website:{...caps,employment_history:2}},translations:{},show_grade:false}};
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
  if(url.href==='https://portfolio.example.org/img/me.webp') {
    return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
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
 await page.addInitScript(()=>{
  if(window!==window.top) window.print=()=>{
   const header=document.querySelector('[data-page="1"] header');
   top.document.documentElement.dataset.printedCv=JSON.stringify({
    name:header.querySelector('h1').textContent,
    display:getComputedStyle(header).display,
    heights:[...header.children].filter(node=>node.tagName!=='IMG').map(node=>node.offsetTop),
    photo:!!header.querySelector('img')?.naturalWidth,
    pages:document.querySelectorAll('[data-page]').length
   });
  };
 });
 await page.goto(origin+'/knowledge');
 assert.equal(await page.getByRole('button',{name:/^Sources/}).count(),0);
 await page.getByRole('button',{name:/^Work & skills/}).click();
 assert.equal(await page.getByRole('button',{name:'Edit CV & website limits'}).count(),0);
 assert.equal(await page.getByRole('button',{name:/Other knowledge/}).count(),0);
 await page.getByRole('button',{name:'Publication settings'}).click();
 await page.getByRole('button',{name:'Edit CV & website limits'}).waitFor();
 await page.getByRole('button',{name:/^Work & skills/}).click();
 const jobs=page.locator('.k-card').filter({has:page.getByRole('button',{name:'Edit Employment history'})});
 assert.equal(await jobs.getByText('CV',{exact:true}).count()>0,true);
 await page.getByRole('button',{name:'Edit Employment history'}).click();
 await page.getByRole('button',{name:'Move Item 2 up',exact:true}).first().click();
 await page.getByRole('button',{name:'Save changes'}).click();
 await page.getByText('Employment history saved.').waitFor();
 assert.equal(current.employment_history[0].employer,'Second Company');
 await page.screenshot({path:'test-results/knowledge-order-'+width+'.png'});
 await page.getByRole('link',{name:'CV editor'}).click();
 const name=page.getByRole('textbox',{name:'Name',exact:true});
 await name.waitFor();
 assert.equal(await name.inputValue(),knowledge.candidate);
 assert.equal(await name.locator('..').locator('[data-knowledge-source]').count(),1);
 const employer=page.getByRole('textbox',{name:'Employer',exact:true});
 assert.equal(await employer.inputValue(),'Second Company');
 assert.equal(await employer.locator('..').locator('[data-knowledge-source]').count(),1);
 assert.equal(await page.getByRole('textbox',{name:'Footer label'}).locator('..').locator('[data-knowledge-source]').count(),0);
 const summaries=page.locator('[data-sort="summary"] textarea');
 assert.deepEqual(await summaries.evaluateAll(nodes=>nodes.map(el=>el.value)),knowledge.background.summary.slice(0,3));
 const headlines=page.locator('[data-sort="headline"] textarea');
 assert.deepEqual(await headlines.evaluateAll(nodes=>nodes.map(el=>el.value)),knowledge.background.headline.slice(0,2));
 assert.equal(await page.getByRole('textbox',{name:'Start date',exact:true}).inputValue(),'2025');
 assert.equal(await page.getByRole('textbox',{name:'End date',exact:true}).inputValue(),'');
 const highlights=page.locator('[data-item="job"] [data-sort="highlight"] textarea');
 assert.deepEqual(await highlights.evaluateAll(nodes=>nodes.map(el=>el.value)),knowledge.employment_history[1].responsibilities);
 // Newlines and delimiters remain inside one row, and reordering/deleting
 // changes only this local draft.
 await summaries.nth(1).fill('Changed second\nwith a newline, and | pipe');
 assert.equal(await summaries.count(),3);
 await page.getByRole('button',{name:'Move summary row 2, 2 of 3'}).press('ArrowUp');
 assert.deepEqual(await summaries.evaluateAll(nodes=>nodes.map(el=>el.value)),['Changed second\nwith a newline, and | pipe','First **summary**','Third summary']);
 await page.getByRole('button',{name:'Add summary row',exact:true}).click();
 await summaries.nth(3).fill('Temporary row');
 await page.getByRole('button',{name:'Remove summary row 4',exact:true}).click();
 assert.equal(await summaries.count(),3);
 await page.getByRole('button',{name:'PT',exact:true}).click();
 assert.deepEqual(await summaries.evaluateAll(nodes=>nodes.map(el=>el.value)),knowledge.background.summary.slice(0,3));
 await page.getByRole('button',{name:'EN',exact:true}).click();
 assert.equal(await summaries.first().inputValue(),'Changed second\nwith a newline, and | pipe');
 await page.locator('summary').filter({hasText:/^Projects/}).press('Enter');
 const stack=page.locator('[data-sort="project-stack"] textarea');
 assert.deepEqual(await stack.evaluateAll(nodes=>nodes.map(el=>el.value)),['First, second','Third']);
 assert.deepEqual(current.background,knowledge.background);

 await page.locator('summary').filter({hasText:/^Tech stack/}).press('Enter');
 await page.getByRole('textbox',{name:'Frontend skill 1'}).waitFor();
 assert.equal(await page.getByRole('textbox',{name:/^Tools & infrastructure skill \d+$/}).count(),18);
 assert.equal(await page.getByRole('textbox',{name:/^Web design & creative tools skill \d+$/}).count(),17);
 const skill=page.getByRole('textbox',{name:'Frontend skill 1'});
 assert.equal(await skill.inputValue(),'React');
 assert.equal(await skill.locator('..').locator('[data-knowledge-source]').count(),1);
 const newSkill=page.getByRole('textbox',{name:'New Frontend skill'});
 await newSkill.fill('A, B');
 await newSkill.press('Enter');
 assert.equal(await page.getByRole('textbox',{name:'Frontend skill 2'}).inputValue(),'A, B');
 await name.fill('João Silva Almeida');
 await page.getByRole('button',{name:'Print / Save PDF'}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.printedCv);
 const printed=await page.evaluate(()=>JSON.parse(document.documentElement.dataset.printedCv));
 assert.equal(printed.display,'block');
 assert.equal(printed.name,'João Silva Almeida');
 assert.equal(printed.photo,true);
 assert.equal(printed.pages,2);
 if(width<850)await page.getByRole('button',{name:'Preview',exact:true}).click();
 const masthead=page.locator('[data-page="1"] header');
 await masthead.waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const displayed=await masthead.evaluate(header=>({
  name:header.querySelector('h1').textContent,
  display:getComputedStyle(header).display,
  heights:[...header.children].filter(node=>node.tagName!=='IMG').map(node=>node.offsetTop),
  photo:!!header.querySelector('img')?.naturalWidth,
  pages:document.querySelectorAll('[data-page]').length
 }));
 assert.deepEqual(displayed,printed);
 assert.ok(displayed.heights.every((height,i)=>i===0||height>displayed.heights[i-1]));
 assert.equal(await page.locator('[data-page="1"]').getByText('Second Company',{exact:true}).count(),1);
 assert.equal(await page.locator('[data-page="1"]').getByText('First Company',{exact:true}).count(),0);
 assert.match(await page.locator('[data-page="1"]').innerText(),/Changed second\s+with a newline, and \| pipe/);
 assert.doesNotMatch(await page.locator('[data-page="1"]').innerText(),/Unpublished summary|Unpublished headline/);
 assert.equal(await page.locator('[data-page="1"] strong').filter({hasText:'summary'}).count(),1);
 assert.deepEqual(current.background,knowledge.background);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'test-results/cv-order-'+width+'.png'});
 await context.close();
}
(async()=>{fs.mkdirSync('test-results',{recursive:true});for(const width of [1280,390]){const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,channel:process.env.CV_BROWSER_CHANNEL||(process.platform==='win32'&&!process.env.CHROMIUM_PATH?'msedge':undefined)});try{await check(browser,width);}finally{await browser.close();}}console.log('Knowledge order and CV projection validated on desktop and mobile');})().catch(e=>{console.error(e);process.exitCode=1});

